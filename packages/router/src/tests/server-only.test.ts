// @vitest-environment node
import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { build, createBuilder, createServer, normalizePath } from 'vite';
import type { InlineConfig, ViteDevServer } from 'vite';
import lithentRouter, { ROUTES_MODULE } from '../vite';
import type { LithentRouterOptions } from '../vite';

/**
 * Server-only modules in browser files (docs/ax-dx DC-2, #188), with real
 * builds and dev servers: a browser module that imports one stops both, and a
 * correct app is never stopped.
 */

const folders: string[] = [];
const servers: ViteDevServer[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map(server => server.close()));
  folders.splice(0).forEach(dir => rmSync(dir, { recursive: true }));
});

const SECRET = 'audit-note';
const APP = {
  'package.json': '{"type":"module"}',
  'src/entry.ts': `import routes from '${ROUTES_MODULE}'; globalThis.routes = routes;`,
  'src/root.ts': 'export default () => null;',
  'src/routes.ts': `import { route } from '@lithent/router/routes';
    export default [route('tasks/:id', 'routes/task.ts')];`,
  'src/data/tasks.server.ts': `export type Task = { note: string };
    export const getTask = (): Task => ({ note: '${SECRET}' });`,
};
/** A route whose loader reads the server-only module, and its screen. */
const route = (screen = '() => null', more = '') =>
  `import { getTask } from '../data/tasks.server'; ${more}
   export const loader = () => getTask(); export default ${screen};`;

const project = (files: Record<string, string>, folder = '') => {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'lithent-server-')));
  folders.push(base);
  const dir = join(base, folder);
  for (const [file, text] of Object.entries({ ...APP, ...files })) {
    mkdirSync(dirname(join(dir, file)), { recursive: true });
    writeFileSync(join(dir, file), text);
  }
  return normalizePath(dir);
};

const config = (
  root: string,
  options: LithentRouterOptions = { serverLoaders: true }
): InlineConfig => ({
  root,
  configFile: false,
  logLevel: 'silent',
  resolve: {
    alias: {
      '@lithent/router/routes': resolve(__dirname, '../routes.ts'),
      '@lithent/router/fs-routes': resolve(__dirname, '../fs-routes.ts'),
    },
  },
  plugins: [lithentRouter({ typegen: false, ...options })],
});

/** Builds the app for the browser: its code, its warnings, or its error. */
const buildApp = async (
  root: string,
  options?: LithentRouterOptions,
  { input = 'src/entry.ts', ssr = false } = {}
) => {
  const warnings: string[] = [];
  const result = await build({
    ...config(root, options),
    build: {
      ssr,
      write: false,
      minify: false,
      rolldownOptions: {
        input: join(root, input),
        onwarn: ({ message }) => void warnings.push(message),
      },
    },
  }).catch((error: Error) => error);
  if (result instanceof Error) return { error: result.message, warnings };
  const { output } = result as { output: { code?: string }[] };
  return { code: output.map(file => file.code || '').join('\n'), warnings };
};

describe('a build with a server-only module in browser code', () => {
  it('fails with the way from the route to the module', async () => {
    const { error } = await buildApp(
      project({
        'src/routes/task.ts': `import { label } from '../label';
          export default () => label();`,
        'src/label.ts': `import { getTask } from './data/tasks.server';
          export const label = () => getTask().note;`,
      })
    );

    expect(error).toContain(
      [
        'Server-only module in browser code: src/data/tasks.server.ts',
        '',
        '  src/routes/task.ts  (/tasks/:id)',
        '  -> src/label.ts',
        '  -> src/data/tasks.server.ts',
        '',
        "The router takes loader, action, middleware and headers out of the browser's copy of a route file, with the imports only they use. This import is still there.",
        'Fix the file that imports it:',
        '- For a value on the page, return it from a loader and read loaderData.',
        '- For a type, write `import type`.',
        '- If it has code for the server and code for the browser, or re-exports both, split it in two.',
        'Or, if the browser may have tasks.server.ts, take ".server" out of its path.',
      ].join('\n')
    );
  });

  it('lists every file that imports it, and every such module', async () => {
    const { error } = await buildApp(
      project({
        'src/routes/task.ts': route(
          '() => [getTask(), label(), db]',
          `import { label } from '../label'; import { db } from '../.server/db';`
        ),
        'src/label.ts': `import { getTask } from './data/tasks.server';
          export const label = () => getTask().note;`,
        'src/.server/db.ts': 'export const db = 1;',
      })
    );

    expect(error).toContain(
      '  src/routes/task.ts  (/tasks/:id)\n  -> src/data/tasks.server.ts'
    );
    expect(error).toContain('  -> src/label.ts\n  -> src/data/tasks.server.ts');
    expect(error).toContain(
      'Server-only module in browser code: src/.server/db.ts'
    );
  });

  it('names the option when loaders run in the browser too', async () => {
    const { error } = await buildApp(
      project({ 'src/routes/task.ts': route() }),
      {}
    );

    expect(error).toContain(
      '  src/routes/task.ts  (/tasks/:id)\n  -> src/data/tasks.server.ts'
    );
    expect(error).toContain('set lithentRouter({ serverLoaders: true })');
  });

  it('starts at the entry when no route leads there, through a cycle', async () => {
    const { error } = await buildApp(
      project({
        'src/entry.ts': `import './a';`,
        'src/a.ts': `import './b'; export const a = 1;`,
        'src/b.ts': `import { a } from './a'; import { getTask } from './data/tasks.server';
          console.log(a, getTask());`,
      })
    );

    expect(error).toContain(
      '  src/entry.ts\n  -> src/a.ts\n  -> src/b.ts\n  -> src/data/tasks.server.ts'
    );
  });

  it('says so before anything the module imports can fail', async () => {
    const { error } = await buildApp(
      project({
        'src/routes/task.ts': route('() => getTask()'),
        'src/data/tasks.server.ts': `import native from './native.js';
          export const getTask = () => native;`,
        'src/data/native.js': '\u0000 not javascript }{',
      })
    );

    expect(error).toContain('Server-only module in browser code');
  });

  it('leaves another error of the build as it is', async () => {
    const { error } = await buildApp(
      project({
        'src/routes/task.ts': route('() => getTask()', `import '../broken';`),
        'src/broken.ts': 'const = ;',
      })
    );

    expect(error).toContain('broken.ts');
    expect(error).not.toContain('Server-only module');
  });
});

describe('a build of a correct app', () => {
  it('passes when only the loader uses it, and leaves its data out', async () => {
    const root = project({ 'src/routes/task.ts': route() });
    const browser = await buildApp(root);
    const server = await buildApp(root, undefined, { ssr: true });

    expect(browser.error).toBeUndefined();
    expect(browser.code).not.toContain(SECRET);
    expect(server.code).toContain(SECRET);
  });

  it.each([
    `import type { Task } from '../data/tasks.server';`,
    `import { type Task } from '../data/tasks.server';`,
    `import { Task } from '../data/tasks.server';`,
  ])('passes with a type: %s', async line => {
    const { error } = await buildApp(
      project({
        'src/routes/task.ts': `${line} export default (task: Task) => task.note;`,
      })
    );

    expect(error).toBeUndefined();
  });

  it('passes with `import type` where TypeScript keeps other imports', async () => {
    const app = (line: string) =>
      buildApp(
        project({
          'tsconfig.json':
            '{"compilerOptions":{"verbatimModuleSyntax":true},"include":["src"]}',
          'src/routes/task.ts': `${line} export default (task: Task) => task.note;`,
        })
      );
    const type = await app(`import type { Task } from '../data/tasks.server';`);
    expect(type.error).toBeUndefined();

    // Here TypeScript keeps `import '../data/tasks.server'`, which runs it.
    const kept = await app(`import { type Task } from '../data/tasks.server';`);
    expect(kept.error).toContain('- For a type, write `import type`.');
  });

  it('passes with a stylesheet of that name, and a file read as text', async () => {
    const { error, code } = await buildApp(
      project({
        'src/routes/task.ts': `import '../page.server.css';
          import text from '../data/tasks.server.ts?raw';
          export default () => text;`,
        'src/page.server.css': 'main { color: red }',
      })
    );

    expect(error).toBeUndefined();
    expect(code).toContain('export type Task');
  });

  it('does not look at packages, nor at where the project is', async () => {
    const { error, code } = await buildApp(
      project(
        {
          'node_modules/kit/package.json':
            '{"name":"kit","type":"module","main":"kit.server.js"}',
          'node_modules/kit/kit.server.js': `export const kit = 'from a package';`,
          'src/routes/task.ts': `import { kit } from 'kit'; export default () => kit;`,
        },
        '.server/app'
      )
    );

    expect(error).toBeUndefined();
    expect(code).toContain('from a package');
  });

  it('keeps the code of a server entry built without `ssr`', async () => {
    const { error, code } = await buildApp(
      project({
        'src/routes/task.ts': 'export default () => null;',
        'src/entry.server.ts': `console.log('server entry');`,
      }),
      undefined,
      { input: 'src/entry.server.ts' }
    );

    expect(error).toBeUndefined();
    expect(code).toContain('server entry');
  });
});

describe('a route file with a server-only name', () => {
  const flat = {
    'src/routes.ts': `import { flatRoutes } from '@lithent/router/fs-routes';
      export default flatRoutes();`,
    'src/routes/task.ts': `import { getTask } from './tasks.server';
      export const loader = () => getTask(); export default () => null;`,
    'src/routes/tasks.server.ts': APP['src/data/tasks.server.ts'],
  };

  it('is refused in both builds: the browser would get the file', async () => {
    const root = project(flat);
    const { error } = await buildApp(root);

    expect(error).toContain(
      [
        'Route file with a server-only name: src/routes/tasks.server.ts  (/tasks/server)',
        '',
        'The browser gets every route file, so a route file cannot be server-only.',
        'Fix: if it is not a route, move it out of the routes folder, for example to src/data.',
        'If it is a route, give it another name. tasks.[server].ts has the same URL with flatRoutes().',
      ].join('\n')
    );
    expect((await buildApp(root, undefined, { ssr: true })).error).toContain(
      'Route file with a server-only name'
    );
  });

  it('has the same URL under the name the error gives', async () => {
    const { error, code } = await buildApp(
      project({
        'src/routes.ts': flat['src/routes.ts'],
        'src/routes/reports.[server].ts': `export default () => 'report page';`,
      })
    );

    expect(error).toBeUndefined();
    expect(code).toMatch(/path: "reports\/server"/);
    expect(code).toContain('report page');
  });

  it('is refused behind a link with another name', async () => {
    const root = project({ 'src/routes/task.ts': '' });
    rmSync(join(root, 'src/routes/task.ts'));
    symlinkSync(
      join(root, 'src/data/tasks.server.ts'),
      join(root, 'src/routes/task.ts')
    );

    expect((await buildApp(root)).error).toContain(
      'Route file with a server-only name: src/data/tasks.server.ts'
    );
  });

  it('is refused in a `.server` folder', async () => {
    const { error } = await buildApp(
      project({
        'src/routes.ts': `import { route } from '@lithent/router/routes';
          export default [route('a', '.server/a.ts'), route('b', '.server/b.ts')];`,
        'src/.server/a.ts': 'export default () => null;',
        'src/.server/b.ts': 'export default () => null;',
      })
    );

    expect(error).toContain(
      'Route file with a server-only name: src/.server/a.ts  (/a)\n  src/.server/b.ts  (/b)\n'
    );
    expect(error).toContain('move it out of the ".server" folder.');
  });
});

describe('a worker', () => {
  const page = (worker: string) => ({
    'src/routes/task.ts': `${worker} export default () => start();`,
    'src/worker.ts': `import { getTask } from './data/tasks.server';
      postMessage(getTask());`,
  });

  it.each([
    `const start = () => new Worker(new URL('../worker.ts', import.meta.url));`,
    `import Task from '../worker?worker'; const start = () => new Task();`,
  ])('stops the build: %s', async worker => {
    const { error } = await buildApp(project(page(worker)));

    expect(error).toContain(
      '  src/worker.ts\n  -> src/data/tasks.server.ts\n\nA worker runs in the browser.'
    );
  });

  it('stops the build when it is the server-only file itself', async () => {
    const { error } = await buildApp(
      project(
        page(
          `const start = () => new Worker(new URL('../data/tasks.server.ts', import.meta.url));`
        )
      )
    );

    expect(error).toContain(
      'Server-only module in browser code: src/data/tasks.server.ts\n\n  src/data/tasks.server.ts\n'
    );
  });

  it('is built with the plugins the app gives it', async () => {
    const root = project({
      'src/routes/task.ts': `import Task from '../worker?worker'; export default () => new Task();`,
      'src/worker.ts': `postMessage('__TEXT__');`,
    });
    const files: string[] = [];
    const transform = (code: string) =>
      code.replace('__TEXT__', 'from the app');
    const common = config(root);
    await build({
      ...common,
      worker: { plugins: () => [{ name: 'app', transform }] },
      build: {
        write: false,
        rolldownOptions: { input: join(root, 'src/entry.ts') },
      },
      plugins: [
        ...common.plugins!,
        {
          name: 'read',
          generateBundle: (_, bundle) =>
            void files.push(
              ...Object.values(bundle).map(file =>
                String('source' in file ? file.source : file.code)
              )
            ),
        },
      ],
    });

    expect(files.join('\n')).toContain('from the app');
  });
});

describe('a Node module in browser code', () => {
  // Vite reports these only in production builds.
  beforeEach(() => void vi.stubEnv('NODE_ENV', 'production'));
  afterEach(() => void vi.unstubAllEnvs());

  it('is reported once, with the way to it, and does not stop the build', async () => {
    const root = project({
      'src/routes/task.ts': `import { size } from '../size'; export default () => size();`,
      'src/size.ts': `import { readFileSync } from 'node:fs';
        export const size = () => typeof window === 'undefined' ? readFileSync('a').length : 0;`,
    });
    const { error, warnings } = await buildApp(root);

    expect(error).toBeUndefined();
    const reports = warnings.filter(text => text.includes('externalized'));
    expect(reports).toHaveLength(1);
    expect(reports[0]).toContain(
      [
        `Module "node:fs" has been externalized for browser compatibility, imported by "${root}/src/size.ts".`,
        '',
        '  src/routes/task.ts  (/tasks/:id)',
        '  -> src/size.ts',
        '  -> node:fs',
      ].join('\n')
    );
  });

  it('gives advice the app can follow when a package imports it', async () => {
    const { warnings } = await buildApp(
      project({
        'node_modules/kit/package.json':
          '{"name":"kit","type":"module","main":"kit.js"}',
        'node_modules/kit/kit.js': `import { readFileSync } from 'node:fs';
          export const read = () => readFileSync('a').length;`,
        'src/routes/task.ts': `import { read } from 'kit'; export default () => read();`,
      })
    );
    const report = warnings.find(text => text.includes('externalized'));

    expect(report).toContain(
      '  src/routes/task.ts  (/tasks/:id)\n  -> node_modules/kit/kit.js\n  -> node:fs'
    );
    expect(report).toContain(
      'If only the server needs this package, import it from a file with ".server" before its extension'
    );
    expect(report).not.toContain('If this file is only for the server');
  });

  it('asks to move the code out when the file is a route', async () => {
    const { warnings } = await buildApp(
      project({
        'src/routes/task.ts': `import { readFileSync } from 'node:fs'; export default () => readFileSync('a');`,
      })
    );
    const report = warnings.find(text => text.includes('externalized'));

    expect(report).toContain(
      'The browser gets this route file. Move the code that needs "node:fs" to a file with ".server" before its extension, and call it from the loader, the action or the middleware: the build then stops when browser code imports it.'
    );
    expect(report).not.toContain('If this file is only for the server');
  });

  it('is reported to the environment that has it', async () => {
    const root = project({
      'src/routes/task.ts': `import { readFileSync } from 'node:fs'; export default () => readFileSync('a');`,
    });
    const found: Record<string, string[]> = { client: [], ssr: [] };
    const input = join(root, 'src/entry.ts');
    const options = (name: string) => ({
      build: {
        write: false,
        rolldownOptions: {
          input,
          onwarn: ({ message }: { message: string }) =>
            void found[name].push(message),
        },
      },
    });
    const builder = await createBuilder({
      ...config(root),
      builder: { sharedPlugins: true },
      environments: { client: options('client'), ssr: options('ssr') },
    });
    await Promise.all(
      Object.values(builder.environments).map(environment =>
        builder.build(environment)
      )
    );

    expect(found.client.join()).toContain('  -> node:fs');
    expect(found.ssr.join()).not.toContain('node:fs');
  });

  it('is not reported when only the loader uses it', async () => {
    const { error, warnings } = await buildApp(
      project({
        'src/routes/task.ts': `import { readFileSync } from 'node:fs';
          export const loader = () => readFileSync('a').length; export default () => null;`,
      })
    );

    expect(error).toBeUndefined();
    expect(warnings.join('\n')).not.toContain('externalized');
  });
});

describe('the dev server', () => {
  const start = async (root: string, options?: LithentRouterOptions) => {
    const server = await createServer({
      ...config(root, options),
      server: { middlewareMode: true, ws: false },
      appType: 'custom',
      optimizeDeps: { noDiscovery: true },
    });
    servers.push(server);
    return server.environments;
  };
  /** Vitest's own servers are left alone: this one stands for `vite dev`. */
  const startDev = async (root: string) => {
    vi.stubEnv('VITEST', undefined);
    try {
      return await start(root);
    } finally {
      vi.unstubAllEnvs();
    }
  };
  const LEAK = { 'src/routes/task.ts': route('() => getTask()') };
  const [PAGE, DATA] = ['/src/routes/task.ts', '/src/data/tasks.server.ts'];

  it('stops at the module, and goes on once the import is gone', async () => {
    const root = project(LEAK);
    const { client, ssr } = await startDev(root);
    await client.transformRequest(ROUTES_MODULE);
    await client.transformRequest(PAGE);
    const error = await client.transformRequest(DATA).catch(e => e);

    expect(error.message).toContain(
      '  src/routes/task.ts  (/tasks/:id)\n  -> src/data/tasks.server.ts'
    );
    expect(error.id).toBe(`${root}${PAGE}`);
    expect((await ssr.transformRequest(DATA))!.code).toContain(SECRET);

    writeFileSync(join(root, PAGE), route());
    client.moduleGraph.onFileChange(`${root}${PAGE}`);
    await client.transformRequest(PAGE);
    expect(
      [...client.moduleGraph.getModuleById(`${root}${DATA}`)!.importers].length
    ).toBe(0);
  });

  it('stops at a module that was warmed up before anything imported it', async () => {
    const { client } = await startDev(project(LEAK));
    expect((await client.transformRequest(DATA))!.code).toContain(SECRET);

    await client.transformRequest(ROUTES_MODULE);
    await client.transformRequest(PAGE);
    await expect(client.transformRequest(DATA)).rejects.toThrow(
      '  src/routes/task.ts  (/tasks/:id)\n  -> src/data/tasks.server.ts'
    );
  });

  it('points at the file the page uses now, not at one it used before', async () => {
    const root = project({
      'src/routes/task.ts': `import { label } from '../label'; export default () => label();`,
      'src/label.ts': `import { getTask } from './data/tasks.server';
        export const label = () => getTask().note;`,
    });
    const { client } = await startDev(root);
    for (const file of [ROUTES_MODULE, PAGE, '/src/label.ts']) {
      await client.transformRequest(file);
    }
    writeFileSync(join(root, PAGE), route('() => getTask()'));
    client.moduleGraph.onFileChange(`${root}${PAGE}`);
    await client.transformRequest(PAGE);
    const error = await client.transformRequest(DATA).catch(e => e);

    expect(error.id).toBe(`${root}${PAGE}`);
    expect(error.message).not.toContain('label.ts');
  });

  it('refuses a route file with a server-only name', async () => {
    const root = project({
      'src/routes.ts': `import { route } from '@lithent/router/routes';
        export default [route('a', 'data/tasks.server.ts')];`,
    });

    await expect(startDev(root)).rejects.toThrow(
      'Route file with a server-only name: src/data/tasks.server.ts  (/a)'
    );
  });

  it('leaves server modules to the tests that import them', async () => {
    const { client } = await start(project(LEAK));
    await client.transformRequest(PAGE);

    expect((await client.transformRequest(DATA))!.code).toContain(SECRET);
  });
});
