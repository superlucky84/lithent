import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { Bug } from '../bugs.ts';
import type { Setup } from '../variants.ts';
import { start, stop } from './processes.ts';
import { RunFailure } from './results.ts';

export const BROWSER_PACKAGE = '@playwright/mcp@0.0.88';

/** To look and to touch. Tools that read the page as text or run code in it stay out. */
const BROWSER_TOOLS = [
  'navigate',
  'navigate_back',
  'take_screenshot',
  'mouse_click_xy',
  'mouse_move_xy',
  'mouse_wheel',
  'press_key',
  'wait_for',
];
const OTHER_BROWSER_TOOLS = [
  'click',
  'close',
  'console_messages',
  'drag',
  'drop',
  'emulate_media',
  'evaluate',
  'file_upload',
  'fill_form',
  'find',
  'handle_dialog',
  'hover',
  'mouse_down',
  'mouse_drag_xy',
  'mouse_up',
  'network_request',
  'network_requests',
  'resize',
  'run_code_unsafe',
  'select_option',
  'snapshot',
  'tabs',
  'type',
];
/** The scripts of the app that an agent can run. */
const SCRIPTS = ['type-check', 'lint', 'build'].map(name => `npm run ${name}`);
const FILE_TOOLS = ['Read', 'Edit', 'Write', 'Glob', 'Grep'];
const browserTool = (name: string) => `mcp__browser__browser_${name}`;

/** All of the environment that an agent sees. The rest may hold keys and tokens. */
const ENVIRONMENT = [
  ...['PATH', 'HOME', 'USER', 'LOGNAME', 'SHELL', 'LANG', 'LC_ALL', 'TZ'],
  ...['TERM', 'TMPDIR'],
  ...['HTTP_PROXY', 'HTTPS_PROXY', 'NO_PROXY'],
  ...['http_proxy', 'https_proxy', 'no_proxy'],
  ...['NODE_EXTRA_CA_CERTS', 'SSL_CERT_FILE'],
  // How Claude Code signs in.
  ...['CLAUDE_CONFIG_DIR', 'CLAUDE_CODE_OAUTH_TOKEN'],
  ...['ANTHROPIC_API_KEY', 'ANTHROPIC_AUTH_TOKEN', 'ANTHROPIC_BASE_URL'],
];

export type Task = { bug: Bug; setup: Setup; dir: string; origin: string };
export type AgentOptions = {
  command: string;
  model: string;
  effort: string;
  budgetUsd: number;
  timeoutMs: number;
  /** Chrome for the browser tools and for `axtape repro`. */
  chrome: string;
  /** Names of more variables that the agent needs. */
  environment: string[];
};

export const promptFor = ({ bug, setup, origin }: Task) =>
  [
    'You work on the web shop in this folder. A customer wrote:',
    `> ${bug.report}`,
    ...(bug.leaveReport
      ? [
          'What the shop saved when the customer pressed "Report a problem" is in reports/report-1.json.',
        ]
      : []),
    `The dev server runs at ${origin} and shows your changes at once. Look at the problem in the browser, find its cause, and correct it in src/. Change only what the correction needs. Then check it, and answer with the cause in one or two sentences. Nobody else is at the browser: do yourself what the customer did.`,
    // Without this, agents join commands and are refused all of them.
    `Edit files with the Edit tool. In the shell you can read files and run ${SCRIPTS.map(script => `\`${script}\``).join(', ')}, each as a command of its own.`,
    ...(setup === 'screenshots'
      ? []
      : [
          'You also have the axtape tools, and `npx @axtape/core repro` in the shell. node_modules/@axtape/core/skills/axtape/SKILL.md says how to use them.',
        ]),
  ].join('\n\n');

/** The programs with more tools for the agent. */
export const serversFor = ({ setup, dir, origin }: Task, chrome: string) => ({
  browser: {
    command: 'npx',
    args: [
      ...['--yes', BROWSER_PACKAGE, '--headless', '--isolated'],
      ...['--no-sandbox', '--executable-path', chrome],
      ...['--viewport-size', '1280x844'],
      ...['--output-dir', `${dir}-browser`],
      ...['--caps', 'vision', '--snapshot-mode', 'none'],
      // Nothing but the shop: this repository, with every answer, is on the web.
      ...['--allowed-origins', origin],
    ],
  },
  ...(setup !== 'screenshots' && {
    axtape: {
      command: join(dir, 'node_modules/.bin/axtape'),
      args: ['mcp', '--bridge-url', origin],
    },
  }),
});

const configOf = ({ dir }: Task) => `${dir}-mcp.json`;

export const argumentsFor = (
  task: Task,
  { model, effort, budgetUsd }: AgentOptions
) => {
  const withAxtape = task.setup !== 'screenshots';
  return [
    ...['--print', promptFor(task)],
    ...['--model', model, '--effort', effort],
    ...['--max-budget-usd', `${budgetUsd}`],
    ...['--output-format', 'stream-json', '--verbose'],
    ...['--no-session-persistence', '--disable-slash-commands'],
    ...['--restricted', '--permission-mode', 'dontAsk'],
    ...['--strict-mcp-config', '--mcp-config', configOf(task)],
    ...['--tools', [...FILE_TOOLS, 'Bash'].join(',')],
    '--allowedTools',
    [
      // Besides src/, everything runs on this computer: scripts, settings of
      // Vite and ESLint, packages.
      ...['Read', 'Glob', 'Grep', `Edit(/${join(task.dir, 'src')}/**)`],
      ...SCRIPTS.map(script => `Bash(${script})`),
      ...BROWSER_TOOLS.map(browserTool),
      ...(withAxtape
        ? [
            'mcp__axtape',
            'Bash(npx @axtape/core repro *)',
            'Bash(npx -y @axtape/core repro *)',
            'Bash(npx axtape repro *)',
          ]
        : []),
    ].join(','),
    '--disallowedTools',
    [
      ...OTHER_BROWSER_TOOLS.map(browserTool),
      // Waits for a person at the browser.
      ...(withAxtape ? ['mcp__axtape__axtape_wait_for_tape'] : []),
    ].join(','),
  ];
};

const environmentFor = ({ chrome, environment }: AgentOptions) => ({
  ...Object.fromEntries(
    [...ENVIRONMENT, ...environment].flatMap(name =>
      process.env[name] === undefined ? [] : [[name, process.env[name]]]
    )
  ),
  AXTAPE_CHROME_PATH: chrome,
});

export type Tokens = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
};

export type AgentRun = {
  /** `out of context`: the talk grew too long, or a picture was too large. */
  end: 'done' | 'out of time' | 'out of budget' | 'out of context';
  /** What the name given for the model stood for. */
  model: string;
  seconds: number;
  turns: number;
  /** How often each tool was called. */
  tools: Record<string, number>;
  /** An agent gives these at its end, so a stopped one leaves `null`. */
  answer: string | null;
  tokens: Tokens | null;
  costUsd: number | null;
  transcript: string;
};

type Message = {
  type: string;
  subtype?: string;
  model?: string;
  mcp_servers?: { name: string; status: string }[];
  is_error?: boolean;
  terminal_reason?: string;
  result?: string;
  num_turns?: number;
  total_cost_usd?: number;
  modelUsage?: Record<
    string,
    {
      inputTokens: number;
      outputTokens: number;
      cacheReadInputTokens: number;
      cacheCreationInputTokens: number;
    }
  >;
  message?: {
    id?: string;
    content?: { type: string; id?: string; name?: string }[];
  };
};

/** Of every model the agent used. `usage` leaves out the turn that broke the budget. */
const tokensOf = ({ modelUsage = {} }: Message): Tokens => {
  const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
  for (const usage of Object.values(modelUsage)) {
    tokens.input += usage.inputTokens;
    tokens.output += usage.outputTokens;
    tokens.cacheRead += usage.cacheReadInputTokens;
    tokens.cacheWrite += usage.cacheCreationInputTokens;
  }
  return tokens;
};

/** How a run ended. `null` when the agent or its provider failed. */
const endOf = (result: Message | undefined, isLate: boolean) => {
  if (result && !result.is_error) return 'done';
  if (result?.subtype === 'error_max_budget_usd') return 'out of budget';
  if (
    ['prompt_too_long', 'image_error'].includes(result?.terminal_reason ?? '')
  )
    return 'out of context';
  return isLate ? 'out of time' : null;
};

export const runAgent = async (
  task: Task,
  options: AgentOptions
): Promise<AgentRun> => {
  const servers = serversFor(task, options.chrome);
  await writeFile(configOf(task), JSON.stringify({ mcpServers: servers }));
  const began = performance.now();
  const passed = () => Math.round((performance.now() - began) / 100) / 10;
  const child = start(options.command, argumentsFor(task, options), {
    cwd: task.dir,
    env: environmentFor(options),
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let errors = '';
  child.once('error', error => (errors += error.message));
  child.stderr!.on('data', chunk => (errors += chunk));

  let isLate = false;
  let timer = setTimeout(() => {
    isLate = true;
    void stop(child);
  }, options.timeoutMs);

  const lines: string[] = [];
  const calls = new Map<string, string>();
  const answers = new Set<string>();
  let model = '';
  let offline = Object.keys(servers);
  let seconds: number | undefined;
  let result: Message | undefined;
  for await (const line of createInterface({ input: child.stdout! })) {
    lines.push(line);
    let message: Message;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }
    if (message.type === 'system' && message.subtype === 'init') {
      model = message.model ?? '';
      offline = offline.filter(
        name =>
          !message.mcp_servers?.some(
            server => server.name === name && server.status === 'connected'
          )
      );
      if (offline.length > 0) void stop(child);
    }
    if (message.type === 'result') {
      result = message;
      seconds = passed();
      // What it started may live on and hold the output open.
      clearTimeout(timer);
      timer = setTimeout(() => void stop(child), 5000);
    }
    if (message.type !== 'assistant' || !message.message) continue;
    if (message.message.id) answers.add(message.message.id);
    for (const { type, id, name } of message.message.content ?? [])
      if (type === 'tool_use' && id && name) calls.set(id, name);
  }
  clearTimeout(timer);
  await stop(child);
  seconds ??= passed();
  const transcript = `${lines.join('\n')}\n`;

  const end = endOf(result, isLate);
  // Without a model, the agent has not even begun.
  if (!model || offline.length > 0 || !end)
    throw new RunFailure(
      (model &&
        offline.length > 0 &&
        `These tools did not start: ${offline.join(', ')}.`) ||
        result?.result ||
        result?.subtype ||
        errors.trim() ||
        'The agent ended without a result.',
      { seconds, costUsd: result?.total_cost_usd, transcript }
    );
  const tools: Record<string, number> = {};
  for (const name of calls.values()) tools[name] = (tools[name] ?? 0) + 1;
  return {
    end,
    model,
    seconds,
    turns: result?.num_turns ?? answers.size,
    tools,
    answer: result?.result ?? null,
    tokens: result ? tokensOf(result) : null,
    costUsd: result?.total_cost_usd ?? null,
    transcript,
  };
};
