import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createInterface } from 'node:readline';
import type { Bug } from '../bugs.ts';
import type { Setup } from '../variants.ts';
import { start, stop } from './processes.ts';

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
const FILE_TOOLS = ['Read', 'Edit', 'Write', 'Glob', 'Grep'];
const browserTool = (name: string) => `mcp__browser__browser_${name}`;

export type Task = { bug: Bug; setup: Setup; dir: string; origin: string };
export type AgentOptions = {
  command: string;
  model: string;
  budgetUsd: number;
  timeoutMs: number;
  /** Chrome for the browser tools and for `axtape repro`. */
  chrome: string;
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
    `The dev server runs at ${origin} and shows your changes at once. Look at the problem in the browser, find its cause, and correct it in src/. Change only what the correction needs. Then check it, and answer with the cause in one or two sentences.`,
    ...(setup === 'screenshots'
      ? []
      : [
          'You also have the axtape tools. node_modules/@axtape/core/skills/axtape/SKILL.md says how to use them.',
        ]),
  ].join('\n\n');

export const argumentsFor = async (
  task: Task,
  { model, budgetUsd, chrome }: AgentOptions
) => {
  const { setup, dir, origin } = task;
  const withAxtape = setup !== 'screenshots';
  const config = `${dir}-mcp.json`;
  await writeFile(
    config,
    JSON.stringify({
      mcpServers: {
        browser: {
          command: 'npx',
          args: [
            ...['--yes', BROWSER_PACKAGE, '--headless', '--isolated'],
            ...['--no-sandbox', '--executable-path', chrome],
            ...['--viewport-size', '1280x844'],
            ...['--output-dir', `${dir}-browser`],
            ...['--caps', 'vision', '--snapshot-mode', 'none'],
          ],
        },
        ...(withAxtape && {
          axtape: {
            command: join(dir, 'node_modules/.bin/axtape'),
            args: ['mcp', '--bridge-url', origin],
          },
        }),
      },
    })
  );
  return [
    ...['--print', promptFor(task)],
    ...['--model', model, '--max-budget-usd', `${budgetUsd}`],
    ...['--output-format', 'stream-json', '--verbose'],
    ...['--no-session-persistence', '--disable-slash-commands'],
    ...['--restricted', '--permission-mode', 'dontAsk'],
    ...['--strict-mcp-config', '--mcp-config', config],
    ...['--tools', [...FILE_TOOLS, 'Bash'].join(',')],
    '--allowedTools',
    [
      ...FILE_TOOLS,
      ...['type-check', 'lint', 'build'].map(name => `Bash(npm run ${name})`),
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
    OTHER_BROWSER_TOOLS.map(browserTool).join(','),
  ];
};

export type Tokens = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
};

export type AgentRun = {
  end: 'done' | 'out of time' | 'out of budget';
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
  is_error?: boolean;
  result?: string;
  num_turns?: number;
  total_cost_usd?: number;
  usage?: Record<string, number>;
  message?: {
    id?: string;
    content?: { type: string; id?: string; name?: string }[];
    usage?: Record<string, number>;
  };
};

/** The agent, its provider or its settings failed. This says nothing about the tools. */
export class AgentFailure extends Error {}

const tokensOf = (usage: Record<string, number> = {}): Tokens => ({
  input: usage.input_tokens ?? 0,
  output: usage.output_tokens ?? 0,
  cacheRead: usage.cache_read_input_tokens ?? 0,
  cacheWrite: usage.cache_creation_input_tokens ?? 0,
});

export const runAgent = async (
  task: Task,
  options: AgentOptions
): Promise<AgentRun> => {
  const args = await argumentsFor(task, options);
  const began = performance.now();
  const child = start(options.command, args, {
    cwd: task.dir,
    env: { ...process.env, AXTAPE_CHROME_PATH: options.chrome },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let failure = '';
  child.once('error', error => (failure += error.message));
  child.stderr!.on('data', chunk => (failure += chunk));

  let isLate = false;
  const timer = setTimeout(() => {
    isLate = true;
    void stop(child);
  }, options.timeoutMs);

  const lines: string[] = [];
  const calls = new Map<string, string>();
  const answers = new Set<string>();
  let result: Message | undefined;
  for await (const line of createInterface({ input: child.stdout! })) {
    lines.push(line);
    let message: Message;
    try {
      message = JSON.parse(line);
    } catch {
      continue;
    }
    if (message.type === 'result') result = message;
    if (message.type !== 'assistant' || !message.message) continue;
    if (message.message.id) answers.add(message.message.id);
    for (const { type, id, name } of message.message.content ?? [])
      if (type === 'tool_use' && id && name) calls.set(id, name);
  }
  clearTimeout(timer);
  await stop(child);
  const seconds = Math.round((performance.now() - began) / 100) / 10;

  const isOverBudget = result?.subtype === 'error_max_budget_usd';
  if (!isLate && !isOverBudget && (!result || result.is_error))
    throw new AgentFailure(
      result?.result ||
        result?.subtype ||
        failure ||
        'The agent ended without a result.'
    );
  const tools: Record<string, number> = {};
  for (const name of calls.values()) tools[name] = (tools[name] ?? 0) + 1;
  return {
    end: isOverBudget
      ? 'out of budget'
      : result && !result.is_error
        ? 'done'
        : 'out of time',
    seconds,
    turns: result?.num_turns ?? answers.size,
    tools,
    answer: result?.result ?? null,
    tokens: result ? tokensOf(result.usage) : null,
    costUsd: result?.total_cost_usd ?? null,
    transcript: `${lines.join('\n')}\n`,
  };
};
