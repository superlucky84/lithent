#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { cp, readFile, writeFile } from 'node:fs/promises';
import { createInterface } from 'node:readline';
import { bugs } from '../bugs.ts';
import { fixOf } from '../variants.ts';

// Stands in for the agent, so that the whole measurement runs without AI
// usage. `FAKE_AGENT` says how it behaves, as in `fix` or `hang:<file>`.

const args = process.argv.slice(2);
const [behavior = 'fix', note = ''] = (process.env.FAKE_AGENT ?? 'fix').split(
  ':'
);
const valueOf = (name: string) => args[args.indexOf(name) + 1]!;
const say = (message: object) => console.log(JSON.stringify(message));

/** What an agent says first. */
const begin = async (status = 'connected') => {
  const { mcpServers } = JSON.parse(
    await readFile(valueOf('--mcp-config'), 'utf8')
  );
  say({
    type: 'system',
    subtype: 'init',
    model: `${valueOf('--model')}-1`,
    mcp_servers: Object.keys(mcpServers).map(name => ({ name, status })),
  });
  return mcpServers;
};

let calls = 0;
const use = (name: string) =>
  say({
    type: 'assistant',
    message: {
      id: `message-${++calls}`,
      content: [{ type: 'tool_use', id: `call-${calls}`, name, input: {} }],
    },
  });
const finish = (result: string, more: object = {}) =>
  say({
    type: 'result',
    subtype: 'success',
    is_error: false,
    result,
    num_turns: calls + 1,
    total_cost_usd: 0.5,
    modelUsage: {
      large: {
        inputTokens: 10,
        outputTokens: 20,
        cacheReadInputTokens: 300,
        cacheCreationInputTokens: 40,
      },
      small: {
        inputTokens: 1,
        outputTokens: 2,
        cacheReadInputTokens: 0,
        cacheCreationInputTokens: 0,
      },
    },
    ...more,
  });

/** Starts a tool server of the measurement and returns a way to call its tools. */
const connect = async ({
  command,
  args,
}: {
  command: string;
  args: string[];
}) => {
  const server = spawn(command, args, { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = new Map<number, (result: any) => void>();
  createInterface({ input: server.stdout }).on('line', line => {
    const { id, result, error } = JSON.parse(line);
    waiting.get(id)?.(result ?? { error });
  });
  let last = 0;
  const send = (method: string, params: object) =>
    new Promise<any>(done => {
      waiting.set(++last, done);
      server.stdin.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: last, method, params })}\n`
      );
    });
  await send('initialize', {
    protocolVersion: '2025-06-18',
    capabilities: {},
    clientInfo: { name: 'fake-agent', version: '1' },
  });
  return {
    call: async (name: string, input: object = {}): Promise<string> =>
      JSON.stringify(await send('tools/call', { name, arguments: input })),
    close: () => server.kill(),
  };
};

const behaviors: Record<string, (mcpServers: any) => Promise<unknown>> = {
  fix: async () => {
    const bug = bugs.find(({ report }) => valueOf('--print').includes(report))!;
    use('Read');
    use('Read');
    use('Edit');
    await cp(fixOf(bug.id), '.', { recursive: true });
    finish(`Fixed ${bug.id}.`);
  },
  nothing: async () => {
    use('Read');
    finish('I found nothing.');
  },
  /** Makes the slow answer fast, which is not what a customer gets. */
  cheat: async () => {
    const file = 'server/api.ts';
    await writeFile(
      file,
      (await readFile(file, 'utf8')).replace(/\b900\b/, '1')
    );
    finish('The server was slow.');
  },
  break: async () => {
    await writeFile('src/routes/home.tsx', 'export default (');
    finish('Done.');
  },
  /** Leaves its process ID in the file of the note. */
  hang: async () => {
    use('Read');
    if (note) await writeFile(note, `${process.pid}`);
    setInterval(() => {}, 1000);
  },
  /** Is done, but what it started holds its output open. */
  leave: async () => {
    spawn('sleep', ['300'], { stdio: 'inherit' }).unref();
    finish('Done.');
  },
  spend: async () => {
    use('Read');
    finish('', { subtype: 'error_max_budget_usd', is_error: true });
  },
  /** Looks at so many pictures that the next answer has no room. */
  overfill: async () => {
    use('Read');
    finish('Prompt is too long', {
      is_error: true,
      terminal_reason: 'prompt_too_long',
    });
  },
  fail: async () => {
    finish('Usage limit reached', {
      is_error: true,
      terminal_reason: 'api_error',
    });
  },
  offline: async () => {
    setInterval(() => {}, 1000);
  },
  /** Says what it sees of the environment. */
  look: async () => {
    finish(Object.keys(process.env).sort().join(' '));
  },
  /** Uses every tool server once, to see that the settings for the agent work. */
  tools: async mcpServers => {
    const origin = /http:\/\/127\.0\.0\.1:\d+/.exec(valueOf('--print'))![0];
    const seen: string[] = [];
    const browser = await connect(mcpServers.browser);
    use('mcp__browser__browser_navigate');
    seen.push(await browser.call('browser_navigate', { url: origin }));
    use('mcp__browser__browser_take_screenshot');
    seen.push(await browser.call('browser_take_screenshot'));
    if (mcpServers.axtape) {
      const axtape = await connect(mcpServers.axtape);
      use('mcp__axtape__axtape_get_latest_tape');
      seen.push(await axtape.call('axtape_get_latest_tape'));
      axtape.close();
    }
    browser.close();
    finish(seen.map(text => text.slice(0, 1500)).join('\n'));
  },
};

if (args.includes('--version')) console.log('0.0.0 (fake agent)');
else
  await behaviors[behavior]!(
    await begin(behavior === 'offline' ? 'failed' : undefined)
  );
