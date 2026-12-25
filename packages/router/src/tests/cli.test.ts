// The `lithent-router` command (docs/ax-dx DC-4, #188), as the app runs it.
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { runCli } from '../vite';

// A test starts the command up to five times: longer on a busy computer.
vi.setConfig({ testTimeout: 60_000 });

const BIN = resolve(__dirname, '../../bin/lithent-router.mjs');
const PLUGIN = resolve(__dirname, '../../dist/vite.mjs');

const [root, objects] = ['app', 'objects'].map(name =>
  mkdtempSync(join(tmpdir(), `lithent-cli-${name}-`))
);
afterAll(() => {
  for (const dir of [root, objects]) {
    rmSync(dir, { recursive: true, force: true });
  }
});

const write = (dir: string, files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), text);
  }
};

beforeAll(() => {
  write(root, {
    // A config that prints, and that would keep the process alive.
    'vite.config.mjs': `
      import lithentRouter from ${JSON.stringify(PLUGIN)};
      console.log('from the config');
      setInterval(() => {}, 1000);
      export default { plugins: [lithentRouter({ appDirectory: 'app' })] };`,
    'other.config.mjs': 'export default {};',
    'app/root.tsx': 'export default 1;',
    'app/routes.ts': `export default [
      { file: 'layout.tsx', children: [
        { path: 'tasks/:id', file: 'task.tsx' },
        { index: true, file: 'home.tsx' },
      ] },
    ];`,
    'app/layout.tsx': 'export default 1;',
    'app/task.tsx': `
      import './data';
      import x from './gone';
      import './list';
      import { defineRouteAgent } from '@lithent/router/agent';
      export const loader = 1;
      export const handle = defineRouteAgent({ actions: [{ name: 'done' }] });
      export default 1;`,
    'app/list.tsx': `import { agentAction } from 'lithent/agent';
      agentAction({ name: 'open' }); agentAction({ name: 'close' });`,
    'app/home.tsx': 'export default 1;',
    'app/data.ts': '',
    'app/data.test.ts': `import './data';`,
    'app/task.test.ts': `import './task';`,
    'app/alone.ts': '',
    'node_modules/@lithent/router/package.json': '{}',
    'node_modules/@lithent/router/agent.js': '',
    'node_modules/lithent/package.json': '{}',
    'node_modules/lithent/agent.js': '',
  });
});

const runIn = (cwd: string, ...args: string[]) => {
  const { stdout, stderr, status } = spawnSync(
    process.execPath,
    [BIN, 'routes', ...args],
    { cwd, encoding: 'utf8', timeout: 30_000 }
  );
  return { stdout, stderr, status };
};
const run = (...args: string[]) => runIn(root, ...args);

const GAPS = `
Could not be read, so something may be missing above:
  app/task.tsx:3 imports "./gone", which was not found
`;

it('shows the app, an address and a file as text', () => {
  expect(run()).toEqual({
    status: 0,
    stderr: 'from the config\n',
    stdout: `app/routes.ts

/               app/root.tsx    Component
  (layout)      app/layout.tsx  Component
    /tasks/:id  app/task.tsx    Component, loader, handle; tools: done
    / (index)   app/home.tsx    Component
${GAPS}`,
  });
  expect(run('/tasks/7').stdout).toBe(`/tasks/:id  (id = 7)  from app/routes.ts

/
  app/root.tsx
    provides  Component
    types     .lithent-router/types/app/+types/root.d.ts

(layout)
  app/layout.tsx
    provides  Component
    types     .lithent-router/types/app/+types/layout.d.ts

/tasks/:id
  app/task.tsx
    provides  Component, loader, handle
    tools     done
    tools     open, close  (app/list.tsx)
    types     .lithent-router/types/app/+types/task.d.ts
    tests     app/task.test.ts
${GAPS}`);
  expect(run('app/data.ts').stdout).toBe(`app/data.ts

Screens that use it, from app/routes.ts
  through app/task.tsx
    /tasks/:id

Tests
  app/data.test.ts
  app/task.test.ts
${GAPS}`);
  expect(run('app/alone.ts').stdout).toBe(`app/alone.ts

No import of a route leads to this file.

No test imports it.
${GAPS}`);
  expect(run('/nope').stdout).toBe('No route matches /nope\n');
});

it('prints only JSON with --json', () => {
  const { stdout, stderr, status } = run('--json', '/');
  expect(status).toBe(0);
  expect(stderr).toBe('from the config\n');
  const report = JSON.parse(stdout);
  expect(report.address).toBe('/');
  expect(report.routers[0].path).toBe('/');
  expect(console.log).not.toBe(console.error);
});

it('fails with the reason and no stack', () => {
  expect(run('app/nope.ts')).toEqual({
    status: 1,
    stdout: '',
    stderr: expect.stringMatching(
      /^from the config\nNo file "app\/nope\.ts" in .*\n$/
    ),
  });
});

it('finds the app from a folder in it', () => {
  // Up to the Vite config, here without a package.json.
  const inside = join(root, 'app');
  expect(runIn(inside).stdout).toBe(run().stdout);
  expect(runIn(inside, 'data.ts').stdout).toBe(run('app/data.ts').stdout);
  // Up to a package.json, where a Vite config is not needed.
  write(objects, { 'nested/package.json': '{}', 'nested/src/deep/a.ts': '' });
  expect(runIn(join(objects, 'nested/src/deep'))).toEqual({
    status: 1,
    stdout: '',
    stderr: expect.stringMatching(
      /^No routes found in .*nested\. There is no Vite config .*name it with --root\.\n$/
    ),
  });
});

it('takes the config, the root and the app directory', async () => {
  const logs: string[] = [];
  const io = { log: (text: string) => logs.push(text) };
  const args = ['--root', root, '--config', join(root, 'other.config.mjs')];
  await expect(runCli(['routes', ...args], io)).rejects.toThrow(
    /No routes found/
  );
  await runCli(['routes', ...args, '--app-dir=app', '/tasks/1', '--json'], io);
  const { routers } = JSON.parse(logs[0]);
  expect(routers[0].routes.at(-1).files[0].types).toBe(
    '.lithent-router/types/app/+types/task.d.ts'
  );
});

it('shows route objects with their place, and each router apart', async () => {
  write(objects, {
    'src/main.ts': `import { createBrowserRouter, createMemoryRouter } from '@lithent/router';
import Home, { loader } from './home';
import { load } from './load';
createBrowserRouter([
  { path: '/', Component: Home, loader: load, children: [{ path: ':id' }] },
]);
createMemoryRouter([{ path: '/', Component: Home }]);`,
    'src/home.ts': 'export default 1;',
    'src/load.ts': 'export const load = 1;',
    'node_modules/@lithent/router/package.json': '{ "main": "./index.js" }',
    'node_modules/@lithent/router/index.js': '',
  });
  const textOf = async (...target: string[]) => {
    const logs: string[] = [];
    await runCli(['routes', '--root', objects, ...target], {
      log: text => logs.push(text),
    });
    return logs.join('\n');
  };
  expect(await textOf()).toBe(`src/main.ts:4

/       src/home.ts    Component
        src/load.ts    loader
  /:id  src/main.ts:5

src/main.ts:7

/  src/home.ts  Component`);
  expect(await textOf('/')).toBe(`/  from src/main.ts:4

/  src/main.ts:5
  src/home.ts
    provides  Component
  src/load.ts
    provides  loader

/  from src/main.ts:7

/  src/main.ts:7
  src/home.ts
    provides  Component`);
  expect(await textOf('src/home.ts')).toBe(`src/home.ts

Screens that use it, from src/main.ts:4
  through src/home.ts
    /
    /:id

Screens that use it, from src/main.ts:7
  through src/home.ts
    /

No test imports it.`);
});

it('explains itself, and says what is wrong with an option', async () => {
  const helpOf = async (...argv: string[]) => {
    const logs: string[] = [];
    await runCli(argv, { log: text => logs.push(text) });
    return logs.join('');
  };
  for (const help of [await helpOf(), await helpOf('--help')]) {
    expect(help).toContain('routes [address | file]');
    expect(help).toContain('typegen');
  }
  expect(await helpOf('-h')).toContain('Commands:');
  expect(await helpOf('routes', '--help')).toContain(
    'lithent-router routes /tasks/42'
  );
  expect(await helpOf('typegen', '-h')).toContain('--out-dir');

  const wrong = (...argv: string[]) => expect(runCli(argv)).rejects;
  await wrong('graph').toThrow('Unknown command "graph"');
  await wrong('routes', '/a', '/b').toThrow('Unexpected argument "/b"');
  await wrong('routes', '--jsn').toThrow('Unknown option "--jsn"');
  await wrong('routes', '--json=1').toThrow('Unknown option "--json=1"');
  await wrong('routes', '--root').toThrow('Missing value for "--root"');
  await wrong('routes', '--root', '--json').toThrow('Missing value');
  await wrong('typegen', 'src').toThrow('Unexpected argument "src"');
});
