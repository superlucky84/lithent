// The structure of an app (docs/ax-dx DC-4, #188): real files, a resolved Vite
// config, and nothing of the app runs.
import { afterAll, describe, expect, it } from 'vitest';
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { resolveConfig } from 'vite';
import type { InlineConfig } from 'vite';
import lithentRouter, { describeRoutes } from '../vite';
import type { LithentRouterOptions, RoutesReport } from '../vite';

const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

const PACKAGES = ['@lithent/router', 'lithent'];

type Files = Record<string, string>;

/** Writes an app and gives the function that asks about it. */
const app = (files: Files, config: InlineConfig = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'lithent-routes-'));
  made.push(root);
  const write = (name: string, text: string) => {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  for (const name of PACKAGES) {
    const dir = `node_modules/${name}`;
    write(`${dir}/package.json`, JSON.stringify({ name, main: './index.js' }));
    write(`${dir}/index.js`, 'export {};');
    write(`${dir}/agent.js`, 'export {};');
    write(`${dir}/server.js`, 'export {};');
  }
  for (const [name, text] of Object.entries(files)) write(name, text);
  const ask = async (target?: string, cwd?: string): Promise<RoutesReport> =>
    describeRoutes({
      config: await resolveConfig(
        { root, configFile: false, logLevel: 'silent', ...config },
        'serve'
      ),
      target,
      cwd: cwd && join(root, cwd),
    });
  return Object.assign(ask, { root });
};

const PAGE = 'export default () => null;';

/** An app with `routes.ts`. */
const framework = (
  files: Files,
  options?: LithentRouterOptions,
  config: InlineConfig = {}
) =>
  app(
    { 'src/root.tsx': PAGE, ...files },
    { ...config, plugins: [lithentRouter(options)] }
  );

const route = (path: string, file: string, children?: string) =>
  `{ path: ${JSON.stringify(path)}, file: ${JSON.stringify(file)}${children ? `, children: ${children}` : ''} }`;

/** Through which files, and the screens: `{ through: paths }`. */
const uses = (report: RoutesReport) =>
  Object.fromEntries(
    report.routers.flatMap(router =>
      router.uses!.map(({ through, paths }) => [through, paths])
    )
  );

const filesOf = (report: RoutesReport) =>
  report.routers.flatMap(router =>
    router.routes!.flatMap(({ files }) => files.map(({ file }) => file))
  );

describe('describeRoutes, routes.ts', () => {
  it('gives the files of an address, layout first', async () => {
    const ask = framework({
      'src/routes.ts': `export default [
        { file: 'layout.tsx', children: [
          { index: true, file: 'home.tsx' },
          ${route('tasks/:id', 'tasks.$id.tsx')},
        ] },
      ];`,
      'src/root.tsx': `export const Layout = 1; export const ErrorBoundary = 1; ${PAGE}`,
      'src/layout.tsx': PAGE,
      'src/home.tsx': PAGE,
      'src/tasks.$id.tsx': `
        import { defineRouteAgent } from '@lithent/router/agent';
        import { agentAction } from 'lithent/agent';
        import type { Task } from './data';
        export { loader } from './data';
        export * from './more';
        export type Props = Task;
        export const helper = 1;
        const DELETE = 'delete_task';
        const rename = { name: 'rename_task' };
        export const handle = defineRouteAgent({
          title: 'A task',
          actions: [{ name: 'set_status' }, { name: DELETE }],
        });
        export default () => { agentAction(rename); agentAction({ name: prefix() }); };`,
      'src/data.ts': 'export const loader = 1; export const other = 1;',
      'src/more.ts': 'export const action = 1; export default 1;',
      'src/tests/task.test.tsx': `import Page from '../tasks.$id';`,
      'src/tests/data.spec.ts': `import { loader } from '../data';`,
      'src/tests/home.test.ts': `import { page } from './helper';`,
      'src/tests/helper.ts': `export { default as page } from '../home';`,
    });
    expect(await ask('/tasks/42?x=1#y')).toEqual({
      address: '/tasks/42?x=1#y',
      routers: [
        {
          source: 'src/routes.ts',
          path: '/tasks/:id',
          params: { id: '42' },
          routes: [
            {
              path: '/',
              files: [
                {
                  file: 'src/root.tsx',
                  provides: ['Component', 'Layout', 'ErrorBoundary'],
                  types: '.lithent-router/types/src/+types/root.d.ts',
                },
              ],
            },
            {
              files: [
                {
                  file: 'src/layout.tsx',
                  provides: ['Component'],
                  types: '.lithent-router/types/src/+types/layout.d.ts',
                },
              ],
            },
            {
              path: '/tasks/:id',
              files: [
                {
                  file: 'src/tasks.$id.tsx',
                  provides: ['Component', 'loader', 'action', 'handle'],
                  tools: [
                    'set_status',
                    'delete_task',
                    'rename_task',
                    '(see line 15)',
                  ],
                  types: '.lithent-router/types/src/+types/tasks.$id.d.ts',
                  tests: ['src/tests/task.test.tsx'],
                },
              ],
            },
          ],
        },
      ],
    });
    // The index route, and a test that gets there through another file.
    const home = await ask('/');
    expect(home.routers[0].routes!.at(-1)).toEqual({
      path: '/',
      index: true,
      files: [
        {
          file: 'src/home.tsx',
          provides: ['Component'],
          types: '.lithent-router/types/src/+types/home.d.ts',
          tests: ['src/tests/home.test.ts'],
        },
      ],
    });
  });

  it('gives the whole app as a tree, and nothing for an unknown address', async () => {
    const ask = framework({
      'src/routes.ts': `export default [
        ${route('shop', 'shop.tsx', `[${route('/shop/:id', 'item.tsx')}]`)},
      ];`,
      'src/shop.tsx': PAGE,
      'src/item.tsx': PAGE,
    });
    expect(await ask()).toEqual({
      routers: [
        {
          source: 'src/routes.ts',
          routes: [
            {
              path: '/',
              files: [{ file: 'src/root.tsx', provides: ['Component'] }],
              children: [
                {
                  path: '/shop',
                  files: [{ file: 'src/shop.tsx', provides: ['Component'] }],
                  children: [
                    {
                      // An absolute path is not added to its parent's.
                      path: '/shop/:id',
                      files: [
                        { file: 'src/item.tsx', provides: ['Component'] },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    expect(await ask('/nope')).toEqual({ address: '/nope', routers: [] });
    expect(filesOf(await ask('http://localhost:5173/shop/1'))).toEqual([
      'src/root.tsx',
      'src/shop.tsx',
      'src/item.tsx',
    ]);
  });

  it('finds the screens of a file by what each file imports', async () => {
    const ask = framework(
      {
        'src/routes.ts': `import { path } from './paths';
          export default [
            { file: 'layout.tsx', children: [${route('a', 'a.tsx')}, ${route('b', 'b.tsx')}] },
            { path, file: 'c.tsx' },
          ];`,
        'src/paths.ts': `export const path = 'c';`,
        'src/entry.client.tsx': `
          import routes from 'virtual:lithent-router/routes';
          import { createBrowserRouter } from '@lithent/router';
          import './styles/main.css';
          createBrowserRouter(routes);`,
        'src/styles/main.css': `@import 'theme.css'; @import url("./print.css");`,
        'src/styles/theme.css': '',
        'src/styles/print.css': '',
        'src/layout.tsx': `import '@/menu'; ${PAGE}`,
        'src/menu.ts': '',
        'src/a.tsx': `import { Button } from './ui'; ${PAGE}`,
        'src/b.tsx': `
          import { Table as T } from './ui';
          import type { Row } from './rows';
          import { type Cell } from './rows';
          const later = () => import('./c.$x');
          new Worker(new URL('./worker.ts', import.meta.url));
          ${PAGE}`,
        'src/c.tsx': `import * as ui from './ui'; ${PAGE}`,
        'src/c.$x.ts': `import data from './data.json';`,
        'src/data.json': '{}',
        'src/worker.ts': '',
        'src/rows.ts': 'export type Row = 1; export type Cell = 1;',
        'src/ui/index.ts': `
          import Label from './Label';
          export { Button } from './Button';
          export * from './Table';
          export * from 'lithent';
          export { Label };
          import './setup';`,
        'src/ui/Button.tsx': 'export const Button = 1;',
        'src/ui/Table.tsx': 'export const Table = 1;',
        'src/ui/Label.tsx': 'export default 1;',
        'src/ui/setup.ts': '',
        'src/unused.ts': '',
      },
      {},
      { resolve: { alias: { '@': '/src' } } }
    );
    const at = async (file: string) => uses(await ask(file));
    const all = ['/', '/a', '/b', '/c'];

    // A layout stands for the screens below it, the entry for every screen.
    expect(await at('src/menu.ts')).toEqual({ 'src/layout.tsx': ['/a', '/b'] });
    expect(await at('src/root.tsx')).toEqual({ 'src/root.tsx': all });
    expect(await at('src/styles/theme.css')).toEqual({
      'src/entry.client.tsx': all,
    });
    expect(await at('src/styles/print.css')).toEqual({
      'src/entry.client.tsx': all,
    });
    expect(await at('src/entry.client.tsx')).toEqual({
      'src/entry.client.tsx': all,
    });
    // routes.ts and what it imports.
    expect(await at('src/routes.ts')).toEqual({ 'src/routes.ts': all });
    expect(await at('src/paths.ts')).toEqual({ 'src/paths.ts': all });
    // Through a file that passes names on, only the names that are taken.
    expect(await at('src/ui/Button.tsx')).toEqual({
      'src/a.tsx': ['/a'],
      'src/c.tsx': ['/c'],
    });
    expect(await at('src/ui/Table.tsx')).toEqual({
      'src/b.tsx': ['/b'],
      'src/c.tsx': ['/c'],
    });
    expect(await at('src/ui/Label.tsx')).toEqual({ 'src/c.tsx': ['/c'] });
    for (const file of ['src/ui/index.ts', 'src/ui/setup.ts']) {
      expect(await at(file)).toEqual({
        'src/a.tsx': ['/a'],
        'src/b.tsx': ['/b'],
        'src/c.tsx': ['/c'],
      });
    }
    // import(), JSON, workers; types are not there when the app runs.
    for (const file of ['src/c.$x.ts', 'src/data.json', 'src/worker.ts']) {
      expect(await at(file)).toEqual({ 'src/b.tsx': ['/b'] });
    }
    expect(await ask('src/rows.ts')).toEqual({
      file: 'src/rows.ts',
      routers: [],
      tests: [],
    });
  });

  it('finds the tests of a file, also through the routes', async () => {
    const ask = framework({
      'src/routes.ts': `export default [${route('a', 'a.tsx')}];`,
      'src/a.tsx': `import './shared'; ${PAGE}`,
      'src/shared.ts': '',
      'src/app.test.ts': `import routes from 'virtual:lithent-router/routes';`,
      'src/shared.spec.jsx': `import './shared';`,
      'tests/none.test.ts': `import { it } from 'vitest-is-not-here';`,
      'e2e/a.spec.ts': `page.goto('/a');`,
    });
    expect(await ask('src/shared.ts')).toEqual({
      file: 'src/shared.ts',
      routers: [
        {
          source: 'src/routes.ts',
          uses: [{ through: 'src/a.tsx', paths: ['/a'] }],
        },
      ],
      tests: ['src/app.test.ts', 'src/shared.spec.jsx'],
      gaps: [
        'tests/none.test.ts:1 imports "vitest-is-not-here", which was not found',
      ],
    });
    // A test is not a test of itself.
    expect((await ask('src/shared.spec.jsx')).tests).toEqual([]);
  });

  it('says what it could not follow, with the line', async () => {
    const ask = framework({
      'src/routes.ts': `export default [${route('a', 'a.tsx')}, ${route('b', 'b.tsx')}, ${route('c', 'c.mdx')}];`,
      'src/a.tsx': `import fs from 'node:fs';
        import path from 'path';
        import x from '~/x';
        import y from 'virtual:y';
        const 한글 = '파일';
        const one = import.meta.glob('./pages/*');
        const two = name => import(\`./\${name}.ts\`);
        const three = new URL('./', import.meta.url);
        export * from './gone';
        ${PAGE}`,
      'src/b.tsx': 'const a = ;\nexport default 1;',
      'src/c.mdx': `import { Chart } from './chart'\nimport './nothing'\n\n# import a from './b'`,
      'src/chart.ts': 'export const Chart = 1;',
    });
    const report = await ask();
    expect(report.gaps).toEqual([
      'src/a.tsx:3 imports "~/x", which was not found',
      'src/a.tsx:9 imports "./gone", which was not found',
      'src/a.tsx:7 has an import() of a computed name',
      'src/a.tsx:6 has an import.meta.glob()',
      'src/b.tsx:1 does not parse: Unexpected token',
      'src/c.mdx imports "./nothing", which was not found',
    ]);
    // What a file gives is left out when it is not known.
    const [root] = report.routers[0].routes!;
    expect(root.children!.map(({ files }) => files[0])).toEqual([
      { file: 'src/a.tsx', provides: ['Component'] },
      { file: 'src/b.tsx' },
      { file: 'src/c.mdx' },
    ]);
    expect(uses(await ask('src/chart.ts'))).toEqual({ 'src/c.mdx': ['/c'] });
  });

  it('leaves out what another file could not follow', async () => {
    const ask = framework({
      'src/routes.ts': `export default [${route('a', 'a.tsx')}];`,
      'src/a.tsx': `import './deep'; ${PAGE}`,
      'src/deep.ts': `import './gone';`,
      'scripts/build.ts': `import(name); import '../src/data';`,
      'src/data.ts': '',
      'src/broken.ts': 'createBrowserRouter([}',
      'src/entry.ts': `import { createBrowserRouter } from '@lithent/router';
        import routes from 'virtual:lithent-router/routes';
        createBrowserRouter(routes, options());`,
    });
    // A file that makes a router and does not parse is about every answer.
    const broken = 'src/broken.ts:1 does not parse: Unexpected token';
    const deep = 'src/deep.ts:1 imports "./gone", which was not found';
    expect((await ask()).gaps).toEqual([broken]);
    expect((await ask('src/data.ts')).gaps).toEqual([broken, deep]);
    // The basename is only about an address.
    expect((await ask('/a')).gaps).toEqual([
      broken,
      'src/entry.ts:3 may have a basename that is not written out in the code: give the address without it',
    ]);
  });

  it('tells a file from an address', async () => {
    const ask = framework({
      'src/routes.ts': `export default [${route('*', 'a.tsx')}];`,
      'src/a.tsx': PAGE,
    });
    expect((await ask('a.tsx', 'src')).file).toBe('src/a.tsx');
    expect((await ask('src/a.tsx', 'src')).file).toBe('src/a.tsx');
    expect((await ask(join(ask.root, 'src/a.tsx'))).file).toBe('src/a.tsx');
    // A file of the computer, and a folder, are addresses here.
    expect((await ask('/etc/hosts')).address).toBe('/etc/hosts');
    expect((await ask('/src')).address).toBe('/src');
    await expect(ask('src/gone.tsx')).rejects.toThrow(
      /No file "src\/gone\.tsx" in .*An address starts with "\/"/
    );
  });

  it('takes the options of the plugin', async () => {
    const files = {
      'app/root.tsx': PAGE,
      'app/routes.ts': `export default [${route('a', 'a.tsx')}];`,
      'app/a.tsx': PAGE,
    };
    const typesOf = async (options: LithentRouterOptions) => {
      const ask = framework(files, { appDirectory: 'app', ...options });
      return (await ask('/a')).routers[0].routes![1].files[0];
    };
    expect(await typesOf({ typegen: { outDir: 'types' } })).toEqual({
      file: 'app/a.tsx',
      provides: ['Component'],
      types: 'types/app/+types/a.d.ts',
    });
    expect(await typesOf({ typegen: false })).toEqual({
      file: 'app/a.tsx',
      provides: ['Component'],
    });
  });

  it('takes the basename and the kind of router from the entry', async () => {
    const files = {
      'src/routes.ts': `export default [${route(':a/:b', 'a.tsx')}, ${route('x', 'x.tsx')}];`,
      'src/a.tsx': PAGE,
      'src/x.tsx': PAGE,
    };
    const entry = (code: string) => ({
      ...files,
      'src/entry.ts': `
        import { createBrowserRouter, createHashRouter } from '@lithent/router';
        import routes from 'virtual:lithent-router/routes';
        ${code}`,
    });
    const pathOf = async (
      code: string,
      target: string,
      config?: InlineConfig
    ) => {
      const ask = framework(entry(code), {}, config);
      const report = await ask(target);
      return [report.routers[0]?.path, ...(report.gaps || [])];
    };
    const literal = `createBrowserRouter(routes, { basename: '/shop' });`;
    expect(await pathOf(literal, '/shop/x')).toEqual(['/x']);
    expect(await pathOf(literal, 'http://localhost/shop/x')).toEqual(['/x']);
    // The address as the links of the app write it.
    expect(await pathOf(literal, '/x')).toEqual(['/x']);
    expect(await pathOf(literal, '/shopping/x')).toEqual(['/:a/:b']);
    expect(
      await pathOf(
        `createBrowserRouter(routes, { basename: import.meta.env.BASE_URL });`,
        '/base/x',
        { base: '/base/' }
      )
    ).toEqual(['/x']);
    expect(
      await pathOf(`createBrowserRouter(routes, { basename: base() });`, '/x')
    ).toEqual([
      '/x',
      'src/entry.ts:4 may have a basename that is not written out in the code: give the address without it',
    ]);
    const hash = `createHashRouter(routes);`;
    expect(await pathOf(hash, 'http://localhost/a/b#/x')).toEqual(['/x']);
    expect(await pathOf(hash, 'http://localhost/a/b')).toEqual(['/']);
    expect(await pathOf(hash, '#/x')).toEqual(['/x']);
    expect(await pathOf(hash, '/x')).toEqual(['/x']);
    expect(await pathOf(literal, 'http://localhost/x#/a/b')).toEqual(['/x']);
  });

  it('stops when the routes cannot be read', async () => {
    await expect(framework({})()).rejects.toThrow(/no routes file in/);
    await expect(
      framework({ 'src/routes.ts': 'export {};' })()
    ).rejects.toThrow(/routes\.ts does not export an array of routes/);
    await expect(
      framework({
        'src/routes.ts': `export default [${route('a', 'a.tsx')}];`,
      })()
    ).rejects.toThrow(
      /src\/routes\.ts names src\/a\.tsx, which does not exist/
    );
    const noRoot = app(
      { 'app/routes.ts': 'export default [];' },
      { plugins: [lithentRouter({ appDirectory: 'app' })] }
    );
    await expect(noRoot()).rejects.toThrow(/no root file in/);
  });
});

describe('describeRoutes, route objects', () => {
  const ROUTER = `import { createBrowserRouter } from '@lithent/router';`;
  const TYPE = `import type { RouteObject } from '@lithent/router';`;

  it('reads the array of createBrowserRouter()', async () => {
    // The shape of the `basic` template.
    const ask = app(
      {
        'src/router.ts': `${ROUTER}
import Root, { ErrorBoundary, Layout } from '@/root';
export const router = createBrowserRouter([
  {
    id: 'root', path: '/', Component: Root, Layout, ErrorBoundary,
    children: [
      { index: true, lazy: () => import('@/routes/_index') },
      { path: ':category', lazy: () => import('@/routes/$category') },
    ],
  },
]);`,
        'src/root.tsx': `export const Layout = 1, ErrorBoundary = 1; ${PAGE}`,
        'src/routes/_index.tsx': `import './$data'; export const loader = 1; ${PAGE}`,
        'src/routes/$category.tsx': PAGE,
        'src/routes/$data.ts': '',
        'src/index.tsx': `import './main.css'; import { router } from './router';`,
        'src/main.css': '',
        'src/router.test.ts': `import { router } from './router';`,
      },
      { resolve: { alias: { '@': '/src' } } }
    );
    const tests = ['src/router.test.ts'];
    const root = {
      path: '/',
      at: 'src/router.ts:4',
      files: [
        {
          file: 'src/root.tsx',
          provides: ['Component', 'Layout', 'ErrorBoundary'],
          tests,
        },
      ],
    };
    expect(await ask('/pasta')).toEqual({
      address: '/pasta',
      routers: [
        {
          source: 'src/router.ts:3',
          path: '/:category',
          params: { category: 'pasta' },
          routes: [
            root,
            {
              path: '/:category',
              at: 'src/router.ts:8',
              files: [
                {
                  file: 'src/routes/$category.tsx',
                  provides: ['Component'],
                  tests,
                },
              ],
            },
          ],
        },
      ],
    });
    expect((await ask()).routers[0].routes![0].children![0]).toEqual({
      path: '/',
      index: true,
      at: 'src/router.ts:7',
      files: [
        {
          file: 'src/routes/_index.tsx',
          provides: ['Component', 'loader'],
          tests,
        },
      ],
    });
    expect(uses(await ask('src/routes/$data.ts'))).toEqual({
      'src/routes/_index.tsx': ['/'],
    });
    expect(uses(await ask('src/main.css'))).toEqual({
      'src/index.tsx': ['/', '/:category'],
    });
    expect(uses(await ask('src/router.ts'))).toEqual({
      'src/router.ts': ['/', '/:category'],
    });
  });

  it('reads an array of type RouteObject[] given to a function', async () => {
    // The shape of showcase/ax-demo.
    const ask = app({
      'src/routes.ts': `${TYPE}
        import Home, { loader } from './home';
        import * as pages from './pages';
        import { Outlet } from '@lithent/router';
        export const routes: RouteObject[] = [
          { path: '/', Component: Outlet, children: [
            { index: true, loader, Component: Home },
            { path: 'cart', Component: pages.Cart },
          ] },
        ];`,
      'src/home.tsx': `export const loader = 1; ${PAGE}`,
      'src/pages/index.ts': `export { Cart } from './cart'; export { Help } from './help';`,
      'src/pages/cart.tsx': 'export const Cart = 1;',
      'src/pages/help.tsx': 'export const Help = 1;',
      'src/make.ts': `${ROUTER} ${TYPE}
        export const make = (routes: RouteObject[]) => createBrowserRouter(routes);`,
      'src/main.ts': `import { make } from './make'; import { routes } from './routes'; make(routes);`,
    });
    const report = await ask();
    expect(report.routers).toHaveLength(1);
    expect(report.routers[0].source).toBe('src/routes.ts:5');
    const [root] = report.routers[0].routes!;
    expect(root.files).toEqual([
      { file: 'src/routes.ts', provides: ['Component'] },
    ]);
    expect(root.children!.map(({ files }) => files)).toEqual([
      [{ file: 'src/home.tsx', provides: ['Component', 'loader'] }],
      [{ file: 'src/pages/cart.tsx', provides: ['Component'] }],
    ]);
    expect(uses(await ask('src/make.ts'))).toEqual({
      'src/main.ts': ['/', '/cart'],
    });
  });

  it('follows names, spreads and strings in parts', async () => {
    const ask = app({
      'src/router.ts': `
        import * as router from '@lithent/router';
        import { admin } from './admin';
        import { PATHS, shared } from './shared';
        const home = { index: true, Component: () => null } as const;
        const make = () => {
          const routes = [
            { path: PATHS.app, caseSensitive: true, children: [
              home,
              { ...shared, path: \`\${PATHS['users']}/:id\`, loader: undefined },
              ...admin,
              { path: 'a' + '/b', children: null, index: false },
            ] },
          ] satisfies unknown[];
          return router.createRouter({ routes, history: null });
        };`,
      'src/shared.ts': `
        export const PATHS = { app: '/app', users: 'users' };
        export const shared = { Component: () => null, action() {} };`,
      'src/admin/index.ts': `export * from './routes';`,
      'src/admin/routes.ts': `${TYPE}
        const list: RouteObject[] = [{ path: 'admin', handle: 1 }];
        export { list as admin };`,
    });
    const report = await ask();
    // The array of admin is a part of the router, not another one.
    expect(report.routers).toHaveLength(1);
    const [root] = report.routers[0].routes!;
    expect(
      root.children!.map(({ path, at, files }) => [
        path,
        at,
        files[0]?.file,
        files[0]?.provides,
      ])
    ).toEqual([
      ['/app', 'src/router.ts:5', 'src/router.ts', ['Component']],
      [
        '/app/users/:id',
        'src/router.ts:10',
        'src/router.ts',
        ['Component', 'action'],
      ],
      [
        '/app/admin',
        'src/admin/routes.ts:2',
        'src/admin/routes.ts',
        ['handle'],
      ],
      ['/app/a/b', 'src/router.ts:12', undefined, undefined],
    ]);
    expect((await ask('/APP')).routers).toEqual([]);
  });

  it('knows what a lazy route takes from its file', async () => {
    const lazy = async (code: string) => {
      const ask = app({
        'src/router.ts': `${ROUTER}
          const page = () => import('./page');
          createBrowserRouter([{ path: '/', loader: () => 1, lazy: ${code} }]);`,
        'src/page.tsx': `export const action = 1; export const Page = 1; ${PAGE}`,
      });
      const { files } = (await ask()).routers[0].routes![0];
      expect(files[0]).toEqual({ file: 'src/router.ts', provides: ['loader'] });
      expect(files[1].file).toBe('src/page.tsx');
      return files[1].provides;
    };
    const all = ['Component', 'action'];
    expect(await lazy('page')).toEqual(all);
    expect(await lazy(`async () => await import('./page')`)).toEqual(all);
    expect(await lazy(`function () { return import('./page.tsx'); }`)).toEqual(
      all
    );
    expect(
      await lazy(`() => import('./page').then(m => ({ default: m.Page }))`)
    ).toEqual(['Component']);
    expect(
      await lazy(
        `async () => { const m = await import('./page'); return { default: m.Page, meta: m.x }; }`
      )
    ).toEqual(['Component', 'meta']);
    // Not known: not said.
    expect(await lazy(`() => import('./page').then(pick)`)).toBeUndefined();
  });

  it('reads only its own code for a part written in the array', async () => {
    const ask = app({
      'src/main.tsx': `${ROUTER}
        import { agentAction } from 'lithent/agent';
        import { defineRouteAgent } from '@lithent/router/agent';
        import { load } from './load';
        import { save } from './save';
        import { client } from './client';
        import './main.css';
        const useTools = () => agentAction({ name: 'find' });
        const Home = () => { useTools(); };
        const loadHome = () => load();
        const router = createBrowserRouter([
          { path: '/', Component: Home, loader: loadHome },
          { path: '/new', action: () => save(), handle: defineRouteAgent({ actions: [{ name: 'add' }] }) },
          { path: '/later', loader: async () => (await import('./later')).default() },
        ]);
        client.start(router);`,
      'src/load.ts': 'export const load = 1;',
      'src/save.ts': 'export const save = 1;',
      'src/later.ts': PAGE,
      'src/client.ts': 'export const client = 1;',
      'src/main.css': '',
    });
    const [router] = (await ask()).routers;
    expect(router.routes!.map(({ files }) => files[0].tools)).toEqual([
      ['find'],
      ['add'],
      undefined,
    ]);
    const all = ['/', '/new', '/later'];
    expect(uses(await ask('src/load.ts'))).toEqual({
      'src/main.tsx:12': ['/'],
    });
    expect(uses(await ask('src/save.ts'))).toEqual({
      'src/main.tsx:13': ['/new'],
    });
    expect(uses(await ask('src/later.ts'))).toEqual({
      'src/main.tsx:14': ['/later'],
    });
    expect(uses(await ask('src/client.ts'))).toEqual({ 'src/main.tsx': all });
    expect(uses(await ask('src/main.css'))['src/main.tsx']).toEqual(all);
  });

  it('keeps routers apart, and one array of two calls together', async () => {
    const ask = app({
      'src/routes.ts': `export const routes = [{ path: '/:page' }];`,
      'src/client.ts': `${ROUTER} import { routes } from './routes';
        createBrowserRouter(routes, { basename: '/app' });`,
      'src/server.ts': `import { createStaticHandler } from '@lithent/router/server';
        import { routes } from './routes'; createStaticHandler(routes);`,
      'src/widget.ts': `import { createMemoryRouter as create } from '@lithent/router';
        create([{ path: '/widget' }]);`,
      'src/other.ts': `import { createBrowserRouter } from 'other-router';
        createBrowserRouter(anything());`,
      'src/widget.test.ts': `${ROUTER} createBrowserRouter([{ path: '/test' }]);`,
      'dist/out.js': `${ROUTER} createBrowserRouter([{ path: '/dist' }]);`,
      '.cache/out.js': `${ROUTER} createBrowserRouter([{ path: '/cache' }]);`,
      'src/types.d.ts': `${ROUTER} createBrowserRouter([{ path: '/types' }]);`,
    });
    expect((await ask()).routers.map(({ source }) => source)).toEqual([
      'src/routes.ts:1',
      'src/widget.ts:2',
    ]);
    const { routers } = await ask('/widget');
    expect(routers.map(({ source, path }) => [source, path])).toEqual([
      ['src/routes.ts:1', '/:page'],
      ['src/widget.ts:2', '/widget'],
    ]);
    expect((await ask('/app/x')).routers[0].params).toEqual({ page: 'x' });
  });

  it.each([
    ['a call', '[...routes()]', '`...routes()`'.slice(4, -1)],
    ['a condition', '[flag && { path: "/" }]', 'flag && { path: "/" }'],
    ['a hole', '[, { path: "/" }]', '[, { path: "/" }]'],
    ['a path', '[{ path: base() }]', 'base()'],
    ['a flag', '[{ path: "/", index: flag }]', 'flag'],
    ['a key', '[{ [key]: 1 }]', '[key]: 1'],
    ['an object spread', '[{ ...more() }]', '...more()'],
    [
      'children',
      '[{ path: "/", children: list.map(x => x) }]',
      'list.map(x => x)',
    ],
    ['lazy', '[{ path: "/", lazy: load(1) }]', 'load(1)'],
    ['lazy of a name', '[{ lazy: () => import(name) }]', 'import(name)'],
    ['a name', 'unknown', 'unknown'],
    ['a result', 'make()', 'make()'],
  ])('stops at %s, with its place', async (_, routes, code) => {
    const ask = app({
      'src/router.ts': `${ROUTER}\nlet flag = 1;\n\ncreateBrowserRouter(${routes});`,
    });
    await expect(ask()).rejects.toThrow(
      `Cannot read the routes at src/router.ts:4: \`${code}\` is not written out in the code.`
    );
  });

  it('stops at an array the code changes, and at one inside itself', async () => {
    const stops = async (code: string, message: string) =>
      expect(app({ 'src/router.ts': `${ROUTER}${code}` })()).rejects.toThrow(
        message
      );
    const array = `const routes = [{ path: '/', children: [] }];`;
    const make = 'createBrowserRouter(routes);';
    const why = 'at src/router.ts:1: `routes` is not written out';
    await stops(`${array} routes.push({}); ${make}`, why);
    await stops(`${array} routes[0].children!.push({}); ${make}`, why);
    await stops(`${array} routes[1] = {}; ${make}`, why);
    await stops(`let routes = []; ${make}`, why);
    await stops(
      `const routes = [{ children: routes }]; ${make}`,
      '`routes` has itself inside'
    );
    await stops(
      `createBrowserRouter([{ lazy: () => pick(import('./a'), import('./b')) }]);`,
      'does not import one file'
    );
    await stops(
      `createBrowserRouter([{ lazy: () => import('./gone') }]);`,
      "`import('./gone')` names a file that was not found"
    );
  });

  it('stops when no routes are found', async () => {
    await expect(app({ 'src/a.ts': '' })()).rejects.toThrow(
      /No routes found in .*has no lithentRouter\(\)/
    );
    await expect(
      app({
        'src/a.ts': `${ROUTER} export const make = routes => createBrowserRouter(routes);`,
      })()
    ).rejects.toThrow('`routes` gets its routes from another function');
  });
});

it('names files from the project root when the app is behind a link', async () => {
  const config = (root: string) => ({ root, plugins: [lithentRouter()] });
  const { root } = framework({
    'src/routes.ts': `export default [${route('a', 'a.tsx')}];`,
    'src/a.tsx': `import './data'; ${PAGE}`,
    'src/data.ts': '',
    'src/a.test.ts': `import './a';`,
  });
  const link = `${root}-link`;
  symlinkSync(root, link);
  made.push(link);
  const ask = async (target: string) =>
    describeRoutes({
      config: await resolveConfig(
        { configFile: false, ...config(link) },
        'serve'
      ),
      target,
    });
  const [, page] = (await ask('/a')).routers[0].routes!;
  expect(page.files).toEqual([
    {
      file: 'src/a.tsx',
      provides: ['Component'],
      types: '.lithent-router/types/src/+types/a.d.ts',
      tests: ['src/a.test.ts'],
    },
  ]);
  expect(uses(await ask(join(link, 'src/data.ts')))).toEqual({
    'src/a.tsx': ['/a'],
  });
});
