// The MCP tool `lithent_get_routes` (docs/ax-dx DC-5, #188), over HTTP, with
// the router that the app has.
import { afterAll, describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { createServer } from 'vite';
import { lithentAgentMcpPlugin } from '../agentMcp';

const ROUTER = resolve(__dirname, '../../../router');

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

const makeApp = (files: Record<string, string>) => {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'lithent-mcp-routes-')));
  made.push(root);
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, name)), { recursive: true });
    writeFileSync(join(root, name), text);
  }
  return root;
};

type Rpc = {
  result: {
    tools: { name: string; inputSchema: object }[];
    structuredContent: Record<string, unknown>;
    content: { text: string }[];
    isError?: boolean;
  };
  error?: { code: number; message: string };
};

/** Runs the dev server of an app and talks to its MCP endpoint. */
const withServer = async (
  root: string,
  use: (rpc: (method: string, params?: object) => Promise<Rpc>) => Promise<void>
) => {
  const server = await createServer({
    root,
    configFile: false,
    logLevel: 'silent',
    server: { host: '127.0.0.1', port: 0 },
    plugins: [lithentAgentMcpPlugin()],
  });
  try {
    await server.listen();
    const { port } = server.httpServer!.address() as AddressInfo;
    await use(async (method, params) => {
      const response = await fetch(`http://127.0.0.1:${port}/__lithent_mcp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      return (await response.json()) as Rpc;
    });
  } finally {
    await server.close();
  }
};

const call = (target?: unknown) => ({
  name: 'lithent_get_routes',
  arguments: target === undefined ? {} : { target },
});

const namesOf = ({ result }: Rpc) => result.tools.map(({ name }) => name);

/** A router that has this for `@lithent/router/vite`. */
const stub = (code: string) =>
  makeApp({
    'package.json': '{}',
    'node_modules/@lithent/router/package.json': JSON.stringify({
      exports: { './vite': './vite.cjs' },
    }),
    'node_modules/@lithent/router/vite.cjs': code,
  });

describe('lithent_get_routes', () => {
  it('gives what `lithent-router routes --json` prints', async () => {
    const root = makeApp({
      'package.json': '{}',
      'src/router.ts': `import { createBrowserRouter } from '@lithent/router';
        createBrowserRouter([{ path: '/tasks/:id', lazy: () => import('./task') }]);`,
      'src/task.ts': `import './data'; export default 1;`,
      'src/data.ts': '',
    });
    mkdirSync(join(root, 'node_modules/@lithent'), { recursive: true });
    symlinkSync(ROUTER, join(root, 'node_modules/@lithent/router'));
    await withServer(root, async rpc => {
      expect(namesOf(await rpc('tools/list'))).toContain('lithent_get_routes');
      const targets = [
        undefined,
        'http://127.0.0.1:5173/tasks/7',
        'src/data.ts',
      ];
      for (const target of targets) {
        const { result } = await rpc('tools/call', call(target));
        const printed = execFileSync(
          process.execPath,
          [
            join(ROUTER, 'bin/lithent-router.mjs'),
            'routes',
            '--json',
            ...(target ? [target] : []),
          ],
          { cwd: root, encoding: 'utf8' }
        );
        expect(result.structuredContent).toEqual(JSON.parse(printed));
        expect(JSON.parse(result.content[0].text)).toEqual(
          result.structuredContent
        );
      }
      const { result } = await rpc('tools/call', call('src/gone.ts'));
      expect(result.isError).toBe(true);
      expect(result.structuredContent).toEqual({
        ok: false,
        error: {
          code: 'ROUTES_ERROR',
          message: expect.stringContaining('No file "src/gone.ts"'),
        },
      });
      expect((await rpc('tools/call', call(7))).error).toEqual({
        code: -32602,
        message: 'target must be a string',
      });
    });
  });

  it('gives the config of the server, and loads the router once', async () => {
    const root = stub(`
      let loads = (globalThis.__loads = (globalThis.__loads || 0) + 1);
      exports.describeRoutes = async ({ config, target }) =>
        ({ root: config.root, command: config.command, target, loads });`);
    await withServer(root, async rpc => {
      await rpc('tools/list');
      const { result } = await rpc('tools/call', call('/a'));
      expect(result.structuredContent).toEqual({
        root,
        command: 'serve',
        target: '/a',
        loads: 1,
      });
    });
  });

  it.each([
    ['has no router', () => makeApp({ 'package.json': '{}' })],
    ['has an older router', () => stub('exports.runTypegen = 1;')],
    ['has a router that fails', () => stub('throw new Error("no");')],
  ])('is not there when the app %s', async (_, app) => {
    await withServer(app(), async rpc => {
      const names = namesOf(await rpc('tools/list'));
      expect(names).toHaveLength(5);
      expect(names).not.toContain('lithent_get_routes');
      expect((await rpc('tools/call', call())).error?.message).toContain(
        'lithent_get_routes'
      );
    });
  });
});
