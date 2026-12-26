// The structure of an app (docs/ax-dx DC-4, #188): real files, a resolved Vite
// config, and nothing of the app runs.
import { describe, expect, it } from 'vitest';
import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { resolveConfig } from 'vite';
import type { InlineConfig } from 'vite';
import lithentRouter, { describeRoutes } from '../vite';
import type { LithentRouterOptions, RoutesReport } from '../vite';
import { PAGE, app, framework, made } from './routes-app';
import type { Files } from './routes-app';

/** After a name that a plugin of the app may know. */
const HINT =
  ' (a name that only a plugin knows is not followed: use resolve.alias or resolve.tsconfigPaths)';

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

  it('follows a name through the files that pass it on', async () => {
    const page = (code: string) => `${code} ${PAGE}`;
    const ask = framework({
      'src/routes.ts': `export default [${'abcdefghijklmnop'
        .split('')
        .map(name => route(name, `${name}.tsx`))
        .join()}];`,
      'src/a.tsx': page(`import { second } from './ui';`),
      'src/b.tsx': page(`import { icons } from './ui';`),
      'src/c.tsx': page(`import Main, { Label } from './ui/main';`),
      'src/d.tsx': page(`import { Row, Cell, type Head } from './ui';`),
      'src/e.tsx': page(`import { nothing, all } from './ui';`),
      'src/f.tsx': page(`import { Own } from './ui/main';`),
      'src/g.tsx': page(`import none from './ui';`),
      'src/h.tsx': page(`import { deep } from './ui';`),
      'src/i.tsx': page(`import { one } from './ui/chain';`),
      'src/j.tsx': page(`import { Row } from './ui/types';`),
      'src/k.tsx': page(`import * as only from './ui/only';`),
      'src/l.tsx': page(`import { missing } from './ui';`),
      'src/m.tsx': page(`import { Named, all } from './ui/named';`),
      'src/ui/only.ts': `export { two } from './chain'; export * as one from './one';`,
      'src/n.tsx': page(`import { 'other' as o, Later } from './ui/named';`),
      'src/o.tsx': page(`import Default from './ui/default';`),
      'src/p.tsx': page(`import { Named, more } from './ui/named';`),
      'src/ui/named.ts': `import Named from './star'; import * as all from './plus';
        export { Named, all, one as 'other', Later, second as more };
        import { one } from './one'; import Later from './later';
        import { second } from './second';`,
      'src/ui/star.ts': `import { a } from './star-uses';
        export * from './deep'; export default a + 1;`,
      'src/ui/star-uses.ts': 'export const a = 1;',
      'src/ui/later.ts': `import { a } from './later-uses';
        export * from './deep'; export default a + 1;`,
      'src/ui/later-uses.ts': 'export const a = 1;',
      'src/ui/default.ts': `import Star from './star';
        import { two } from './two'; export default Star; export { two };`,
      'src/ui/index.ts': `
        export * from 'lithent';
        export * from './first';
        export * from './second';
        export type { Row } from './types';
        import * as every from './every';
        export { every as all };`,
      'src/ui/first.ts': `export const first = 1; export default 1;
        export * from './index';`,
      'src/ui/second.ts': `export const second = 1;
        export * as icons from './icons';
        export * from './middle';`,
      'src/ui/middle.ts': `export * from './types'; export * from './deep';`,
      'src/ui/deep.ts': 'export const deep = 1;',
      'src/ui/icons.ts': `export * from './plus'; export * from './minus';`,
      'src/ui/plus.ts': '',
      'src/ui/minus.ts': '',
      'src/ui/chain.ts': `export { one } from './link'; export { two } from './two';`,
      'src/ui/link.ts': `import { one } from './one'; import { two } from './two'; export { one, two };`,
      'src/ui/one.ts': 'export const one = 1;',
      'src/ui/two.ts': 'export const two = 1;',
      'src/ui/every.ts': '',
      'src/ui/types.ts':
        'export type Cell = 1; export interface Row {}; export type Head = 1;',
      'src/ui/main.ts': `export { default } from './Main';
        import { Label } from './Label'; export { Label };
        export { other } from './other';
        export const Own = 1;`,
      'src/ui/Main.ts': `import './cycle'; export default 1;`,
      'src/ui/Label.ts': `import { x } from './cycle'; export const Label = 1;`,
      'src/ui/other.ts': 'export const other = 1;',
      'src/ui/cycle.ts': `import './Label'; import './Main'; export const x = 1;`,
    });
    const at = async (file: string) => Object.keys(uses(await ask(file)));
    const [a, b, c, e, f, g, h, i, k, l, m, n, o, p] = 'abcefghiklmnop'
      .split('')
      .map(x => `src/${x}.tsx`);
    expect(await at('src/ui/first.ts')).toEqual([]);
    expect(await at('src/ui/second.ts')).toEqual([a, b, h, p]);
    expect(await at('src/ui/deep.ts')).toEqual([h]);
    expect(await at('src/ui/icons.ts')).toEqual([b]);
    expect(await at('src/ui/plus.ts')).toEqual([b, m]);
    expect(await at('src/ui/minus.ts')).toEqual([b]);
    expect(await at('src/ui/one.ts')).toEqual([i, k, n]);
    expect(await at('src/ui/link.ts')).toEqual([i]);
    expect(await at('src/ui/two.ts')).toEqual([k]);
    expect(await at('src/ui/star.ts')).toEqual([m, o, p]);
    expect(await at('src/ui/star-uses.ts')).toEqual([m, o, p]);
    expect(await at('src/ui/later-uses.ts')).toEqual([n]);
    // Not `d`, which takes only types.
    expect(await at('src/ui/index.ts')).toEqual([a, b, e, g, h, l]);
    expect(await at('src/ui/every.ts')).toEqual([e]);
    expect(await at('src/ui/types.ts')).toEqual([]);
    // The code of `main.ts` may use what it imports.
    expect(await at('src/ui/Main.ts')).toEqual([c, f]);
    expect(await at('src/ui/Label.ts')).toEqual([c, f]);
    expect(await at('src/ui/cycle.ts')).toEqual([c, f]);
    expect(await at('src/ui/main.ts')).toEqual([c, f]);
    expect(await at('src/ui/other.ts')).toEqual([]);
  });

  it('reads the names in strings, stylesheets and markdown', async () => {
    const ask = framework({
      'src/routes.ts': `export default [${route('a', 'a.tsx')}, ${route('b', 'b.mdx')}];`,
      'src/a.tsx': `
        import("./one"); import(\`./two\`);
        new URL("./three.png", import.meta.url);
        new URL(\`./four.png\`, import.meta.url);
        // new URL('./unused.ts', import.meta.url)
        import.meta.env.DEV; import './a.sass'; import './e.css';
        import './a.scss'; import './b.less'; import './c.module.css';
        ${PAGE}`,
      'src/a.scss': `@use 'sass:math'; @use 'vars'; @import 'folder';
        /* @import './gone'; */
        // @import './gone';
        @import '$missing';`,
      'src/_vars.scss': '',
      'src/a.sass': `@use 'more'`,
      'src/_more.scss': '',
      'src/folder/_index.scss': '',
      // The rules of Sass are not those of CSS, and `./` is not the public folder.
      'src/e.css': `@import 'more';\n@import 'folder';
        a { background: url(./both.png) }`,
      'src/both.png': '',
      'public/both.png': '',
      'src/b.less': `@import (reference) "mixins"; @import "nowhere";`,
      'src/mixins.less': '',
      'src/c.module.css': `@import url('print.css') print;
        .a { composes: b from './d.module.css'; background: url(five.svg?raw#x); }
        .b { background: url("/public.png"), url(#here), url(data:image/png;base64,AA==); }
        @keyframes x { from { top: 0 } }
        .c { background: url('/six.png'); }`,
      'src/print.css': '',
      'src/d.module.css': '',
      'src/five.svg': '',
      'six.png': '',
      'public/public.png': '',
      'src/b.mdx': `import { x } from './seven'\n\n\`\`\`js\nimport y from './gone'\n\`\`\`\n`,
      ...Object.fromEntries(
        ['one.ts', 'two.ts', 'three.png', 'four.png', 'seven.ts', 'unused.ts']
          .map(name => `src/${name}`)
          .map(name => [name, ''])
      ),
    });
    for (const name of [
      ...[
        'one.ts',
        'two.ts',
        'three.png',
        'four.png',
        '_vars.scss',
        '_more.scss',
        'both.png',
      ],
      ...['folder/_index.scss', 'mixins.less', 'print.css', 'd.module.css'],
      ...['five.svg', '../six.png'],
    ]) {
      const report = await ask(join('src', name));
      expect([name, uses(report)]).toEqual([name, { 'src/a.tsx': ['/a'] }]);
      expect(report.gaps).toEqual([
        'src/a.scss:4 names "$missing", which was not found',
        'src/b.less:1 names "nowhere", which was not found',
        'src/e.css:1 names "more", which was not found',
        'src/e.css:2 names "folder", which was not found',
      ]);
    }
    expect(uses(await ask('src/seven.ts'))).toEqual({ 'src/b.mdx': ['/b'] });
    expect(uses(await ask('src/unused.ts'))).toEqual({});
  });

  it('starts at the page and at the script that loads the routes', async () => {
    const ask = framework({
      'index.html': `<!-- <script src="/src/old.ts"></script> -->
        <link rel="icon" href="/icon.png">
        <link rel="stylesheet" href="/src/page.css">
        <script type="module" src="src/index.tsx"></script>
        <script>console.log('no names')</script>
        <script type="module">import './src/inline';</script>`,
      'other.html': `<script type="module" src="/src/other.ts"></script><img src="gone.png">`,
      'public/icon.png': '',
      'src/page.css': '',
      'src/routes.ts': `export default [${route('a', 'a.tsx')}];`,
      'src/a.tsx': PAGE,
      'src/index.tsx': `import './index.css'; import { start } from './app'; start();`,
      'src/index.css': '',
      // The routes, by way of another file.
      'src/app.ts': `import './app.css'; import { list } from './list';
        import { createBrowserRouter } from '@lithent/router';
        export const start = () => createBrowserRouter(list, { basename: '/x' });`,
      'src/app.css': '',
      'src/list.ts': `import routes from 'virtual:lithent-router/routes'; export { routes as list };`,
      'src/other.ts': `import './other.css';`,
      'src/other.css': '',
      'src/old.ts': '',
      // Two files that import each other.
      'src/one.ts': `import './two'; import './list'; import './pair';`,
      'src/two.ts': `import './one';`,
      'src/pair.ts': '',
    });
    const screens = ['/', '/a'];
    const gap = 'index.html:6 has a script with imports in the page';
    expect(await ask('src/page.css')).toEqual({
      file: 'src/page.css',
      routers: [
        {
          source: 'src/routes.ts',
          uses: [{ through: 'index.html', paths: screens }],
        },
      ],
      tests: [],
      gaps: [gap],
    });
    expect(uses(await ask('index.html'))).toEqual({ 'index.html': screens });
    for (const file of ['index.css', 'app.css', 'app.ts', 'index.tsx']) {
      expect(uses(await ask(`src/${file}`))).toEqual({
        'src/index.tsx': screens,
      });
    }
    expect(uses(await ask('src/pair.ts'))).toEqual({
      'src/one.ts': screens,
      'src/two.ts': screens,
    });
    for (const file of ['src/other.css', 'src/old.ts']) {
      expect(uses(await ask(file))).toEqual({});
    }
    expect((await ask('/x/a')).routers[0].path).toBe('/a');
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
        `tests/none.test.ts:1 imports "vitest-is-not-here", which was not found${HINT}`,
      ],
    });
    // A test is not a test of itself.
    expect((await ask('src/shared.spec.jsx')).tests).toEqual([]);
  });

  it('does not go from a page back through the router', async () => {
    const pages = {
      'index.html': '<script type="module" src="/src/main.ts"></script>',
      'src/a.tsx': `import { router } from './router'; ${PAGE}`,
      'src/b.tsx': `import './theme'; ${PAGE}`,
      'src/theme.ts': `import { registerAgentTool } from 'lithent/agent';
        registerAgentTool(host, { name: 'set_theme' });`,
      'src/logo.ts': '',
      'src/a.test.ts': `import './a';`,
      'src/app.test.ts': `import './router';`,
      'src/main.test.ts': `import './main';`,
    };
    const list = framework({
      ...pages,
      'src/routes.ts': `export default [${route('a', 'a.tsx')}, ${route('b', 'b.tsx')}];`,
      'src/main.ts': `import './router'; import './logo';`,
      'src/router.ts': `import routes from 'virtual:lithent-router/routes';
        import { createBrowserRouter } from '@lithent/router';
        export const router = createBrowserRouter(routes);`,
    });
    const objects = app({
      ...pages,
      'src/main.ts': `import './router'; import './logo';`,
      'src/router.ts': `import { createBrowserRouter } from '@lithent/router';
        export const router = createBrowserRouter([
          { path: '/a', lazy: () => import('./a') },
          { path: '/b', lazy: () => import('./b') },
        ]);`,
    });
    for (const ask of [list, objects]) {
      const report = await ask('src/theme.ts');
      expect(uses(report)).toEqual({ 'src/b.tsx': ['/b'] });
      // A test that has the router itself has every page.
      expect(report.tests).toEqual(['src/app.test.ts', 'src/main.test.ts']);
      const [a] = (await ask('/a')).routers[0].routes!.slice(-1);
      expect(a.files[0].toolFiles).toBeUndefined();
      expect(uses(await ask('src/logo.ts'))).toMatchObject({
        'src/main.ts': expect.arrayContaining(['/a', '/b']),
      });
    }

    // The router in the script of the page, which its pages import.
    const main = app({
      ...pages,
      'src/a.tsx': `import { router } from './main'; import './logo'; ${PAGE}`,
      'src/main.ts': `import { createBrowserRouter } from '@lithent/router';
        export const router = createBrowserRouter([
          { path: '/a', lazy: () => import('./a') },
          { path: '/b', lazy: () => import('./b') },
        ]);`,
    });
    expect(uses(await main('src/logo.ts'))).toEqual({ 'src/a.tsx': ['/a'] });

    // A page that takes something from the script that starts the app.
    const start = app({
      ...pages,
      'src/a.tsx': `import { store } from './main'; ${PAGE}`,
      'src/main.ts': `import './router'; import './logo'; export const store = 1;`,
      'src/router.ts': `import { createBrowserRouter } from '@lithent/router';
        export const router = createBrowserRouter([
          { path: '/a', lazy: () => import('./a') },
          { path: '/b', lazy: () => import('./b') },
        ]);`,
    });
    expect(uses(await start('src/logo.ts'))).toEqual({
      'src/a.tsx': ['/a'],
      'src/main.ts': ['/a', '/b'],
    });
  });

  it('keeps the routers of an app apart', async () => {
    const router = (name: string) =>
      `import { createBrowserRouter, createMemoryRouter } from '@lithent/router';
      import './${name}-setup';
      export const ${name} = createMemoryRouter([
        { path: '/${name}', lazy: () => import('./${name}-page') },
      ]);`;
    const ask = app({
      'index.html': '<script type="module" src="/src/main.ts"></script>',
      'src/main.ts': `import './one'; import './two'; import './three';`,
      'src/one.ts': router('one'),
      'src/one-setup.ts': '',
      'src/one-page.tsx': PAGE,
      'src/two.ts': router('two'),
      'src/two-setup.ts': '',
      // A page with a router in it, which the page of that router imports.
      'src/two-page.tsx': `import { inner } from './inner'; ${PAGE}`,
      'src/inner.ts': router('inner'),
      'src/inner-setup.ts': '',
      'src/inner-page.tsx': `import { inner } from './inner'; import './deep'; ${PAGE}`,
      'src/deep.ts': '',
      'src/three.ts': '',
    });
    const all = async (file: string) =>
      Object.fromEntries(
        (await ask(file)).routers.map(({ source, uses }) => [
          source.replace(/^src\/|:.*/g, ''),
          Object.fromEntries(
            uses!.map(({ through, paths }) => [
              through.replace(/^src\/|:.*/g, ''),
              paths,
            ])
          ),
        ])
      );
    expect(await all('src/one-page.tsx')).toEqual({
      'one.ts': { 'one-page.tsx': ['/one'] },
    });
    // It runs with the app, whichever router it stands beside.
    expect(await all('src/one-setup.ts')).toEqual({
      'one.ts': { 'one.ts': ['/one'] },
      'two.ts': { 'main.ts': ['/two'] },
      'inner.ts': { 'main.ts': ['/inner'] },
    });
    expect(await all('src/deep.ts')).toEqual({
      'inner.ts': { 'inner-page.tsx': ['/inner'] },
      'two.ts': { 'two-page.tsx': ['/two'] },
    });
    expect(await all('src/three.ts')).toEqual({
      'one.ts': { 'main.ts': ['/one'] },
      'two.ts': { 'main.ts': ['/two'] },
      'inner.ts': { 'main.ts': ['/inner'] },
    });
  });

  it('names the files behind a screen that register tools', async () => {
    const tool = (name: string) =>
      `import { agentAction } from 'lithent/agent';
      export const use = () => agentAction({ name: '${name}' });`;
    const ask = framework({
      'src/routes.ts': `export default [${route('a', 'a.tsx')}];`,
      'src/a.tsx': `import { use } from './list'; import './style.css';
        import { agentAction } from 'lithent/agent';
        agentAction({ name: 'own' }); ${PAGE}`,
      'src/list.tsx': `${tool('add_task')} import './row';`,
      'src/row.tsx': tool('open_task'),
      'src/other.tsx': tool('other'),
      'src/style.css': '',
    });
    expect((await ask('/a')).routers[0].routes![1].files).toEqual([
      {
        file: 'src/a.tsx',
        provides: ['Component'],
        tools: ['own'],
        toolFiles: [
          { file: 'src/list.tsx', tools: ['add_task'] },
          { file: 'src/row.tsx', tools: ['open_task'] },
        ],
        types: '.lithent-router/types/src/+types/a.d.ts',
      },
    ]);
    // Not once for every screen, in the answer for the app.
    const [root] = (await ask()).routers[0].routes!;
    expect(root.children![0].files[0]).toEqual({
      file: 'src/a.tsx',
      provides: ['Component'],
      tools: ['own'],
    });
  });

  it('says that a public file is not looked for', async () => {
    const files = {
      'src/routes.ts': `export default [${route('a', 'a.tsx')}];`,
      'src/a.tsx': `export default () => <img src="/logo.svg" />;`,
      'public/logo.svg': '',
      'public-key.txt': '',
    };
    const gap =
      'public/logo.svg is in the public folder: code names it by its address, which is not looked for';
    const report = await framework(files)('public/logo.svg');
    expect(report.routers).toEqual([]);
    expect(report.gaps).toEqual([gap]);
    expect((await framework(files)('public-key.txt')).gaps).toBeUndefined();
    const none = framework(files, undefined, { publicDir: false });
    expect((await none('public/logo.svg')).gaps).toBeUndefined();
  });

  it('goes on when a router besides routes.ts cannot be read', async () => {
    for (const page of [
      '',
      '<script type="module" src="/render.ts"></script>',
    ]) {
      const ask = framework({
        // Also when the app loads it: `routes.ts` is read as a whole.
        'index.html': page,
        'src/routes.ts': `export default [${route('a', 'a.tsx')}];`,
        'src/a.tsx': PAGE,
        'render.ts': `import { createMemoryRouter } from '@lithent/router';
          createMemoryRouter(all());
          createMemoryRouter([{ path: '/b' }, one()]);`,
      });
      const report = await ask('/a');
      expect(report.routers).toHaveLength(1);
      expect(report.gaps).toEqual([
        'render.ts:2 `all()` is not written out in the code',
        'render.ts:3 `one()` is not written out in the code',
      ]);
      expect((await ask('/b')).routers).toEqual([]);
    }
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
      `src/a.tsx:3 imports "~/x", which was not found${HINT}`,
      'src/a.tsx:6 has an import.meta.glob()',
      'src/a.tsx:7 has an import() of a computed name',
      'src/a.tsx:9 imports "./gone", which was not found',
      'src/b.tsx:1 does not parse: Unexpected token',
      'src/c.mdx:2 names "./nothing", which was not found',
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
    // The basename is only about an address, as are the tools of `deep.ts`.
    expect((await ask('/a')).gaps).toEqual([
      broken,
      deep,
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

    // `appDirectory` finds the routes without the plugin, and before it.
    const ask = async (plugins: InlineConfig['plugins']) => {
      const { root } = app({
        ...files,
        'src/root.tsx': PAGE,
        'src/routes.ts': 'export default [];',
      });
      const config = await resolveConfig(
        { root, configFile: false, plugins },
        'serve'
      );
      const report = await describeRoutes({
        config,
        target: '/a',
        appDirectory: 'app',
      });
      return report.routers[0].routes![1].files[0].types;
    };
    expect(await ask([])).toBe('.lithent-router/types/app/+types/a.d.ts');
    expect(await ask([lithentRouter({ typegen: { outDir: 'types' } })])).toBe(
      'types/app/+types/a.d.ts'
    );
  });

  it('adds the routers that the app makes besides routes.ts', async () => {
    const ask = framework({
      'src/routes.ts': `export default [${route('a', 'a.tsx')}];`,
      'src/a.tsx': PAGE,
      'src/widget.tsx': `import { createMemoryRouter } from '@lithent/router';
        import { Card } from './card';
        createMemoryRouter([{ path: '/a', Component: Card }]);`,
      'src/card.tsx': 'export const Card = 1;',
      // Not a router: nothing takes the array.
      'src/menu.ts': `import type { RouteObject } from '@lithent/router';
        export const menu: RouteObject[] = items();`,
    });
    const { routers } = await ask('/a');
    expect(routers.map(({ source }) => source)).toEqual([
      'src/routes.ts',
      'src/widget.tsx:3',
    ]);
    // Only the files of routes.ts have a `+types` file.
    expect(routers[1].routes![0].files).toEqual([
      { file: 'src/card.tsx', provides: ['Component'] },
    ]);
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
    // A function of the app makes the router.
    const made = `const make = (list: any) =>
      createBrowserRouter(list, { basename: '/shop' }); make(routes);`;
    expect(await pathOf(made, '/shop/x')).toEqual(['/x']);
    const picked = `(test ? createBrowserRouter : createHashRouter)(routes);`;
    expect(await pathOf(picked, '/x')).toEqual([
      '/x',
      'src/entry.ts:4 may have a basename that is not written out in the code: give the address without it',
    ]);
    const hash = `createHashRouter(routes);`;
    expect(await pathOf(hash, 'http://localhost/a/b#/x')).toEqual(['/x']);
    expect(await pathOf(hash, 'http://localhost/a/b')).toEqual(['/']);
    expect(await pathOf(hash, '#/x')).toEqual(['/x']);
    expect(
      await pathOf(
        `${hash} createBrowserRouter(routes);`,
        'http://localhost/a/b#/x'
      )
    ).toEqual(['/x']);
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

  it('reads every way to write a value', async () => {
    const read = async (route: string, more = '', files: Files = {}) => {
      const ask = app({
        'src/router.ts': `${ROUTER} ${more}
          createBrowserRouter([${route}]);`,
        ...files,
      });
      const [first] = (await ask()).routers[0].routes!;
      return first;
    };
    const pathOf = async (path: string, more?: string, files?: Files) =>
      (await read(`{ path: ${path} }`, more, files)).path;
    const stops = (path: string, more?: string, files?: Files) =>
      expect(pathOf(path, more, files)).rejects.toThrow(`\`${path}\` is not`);

    expect((await read(`{ 'path': '/a', ['index']: null }`)).path).toBe('/a');
    const base = `const base = { a: '/base' };`;
    expect(await pathOf(`all['a']`, `const all = { 'a': '/a' };`)).toBe('/a');
    expect(
      await pathOf('all.a', `${base} const all = { ...base, a: '/a' };`)
    ).toBe('/a');
    await stops('all.a', `${base} const all = { a: '/a', ...base };`);
    await stops('all.a', `const all = { a: '/a', [key]: '/b' };`);
    await stops('all[key]', `const all = { a: '/a' };`);
    await stops('all.b', `const all = { a: '/a' };`);
    await stops('all.a', `const all = make();`);
    await stops('a', `const { a } = { a: '/a' };`);
    await stops('1');
    await stops(`'/a' - '/b'`);
    await stops('`/${name}`');
    await stops(`'/' + name`);

    const paths = { 'src/paths.ts': `export const a = '/a';` };
    expect(
      await pathOf('paths.a', `import * as paths from './paths';`, paths)
    ).toBe('/a');
    await stops('paths.b', `import * as paths from './paths';`, paths);
    await stops('b', `import { b } from './paths';`, paths);
    await stops('b', `import { b } from 'lithent';`);
    expect(
      await pathOf('a', `import a from './paths';`, {
        'src/paths.ts': `const a = '/a'; export const b = '/b'; export default a;`,
      })
    ).toBe('/a');
    expect(
      await pathOf('b', `import { b } from './paths';`, {
        'src/paths.ts': `export { x } from './x'; export * from './more';`,
        'src/x.ts': 'export const x = 1;',
        'src/more.ts': `const a = '/a', c = '/c'; export { c, a as 'b' };`,
      })
    ).toBe('/a');
  });

  it('knows the file of each part', async () => {
    const files = {
      'src/page.tsx': `export const loader = 1; export { helper as Page } from './helper'; ${PAGE}`,
      'src/helper.ts': 'export const helper = 1;',
      'src/more.ts': `export * from './again'; export const Shown = 1;`,
      'src/again.ts': `export * from './more'; export const action = 1; export default 1;`,
      'src/star.ts': `export * from './again';`,
      'src/api.ts': 'export const api = { load: 1 };',
      'src/lib.ts': `export { api } from './api';`,
    };
    const partsOf = async (route: string) => {
      const ask = app({
        ...files,
        'src/router.ts': `${ROUTER}
          import Page, { loader, Page as Named } from './page';
          import * as page from './page';
          import { api } from './lib';
          import { Outlet } from '@lithent/router';
          import * as router from '@lithent/router';
          function Local() {}
          class Old {}
          const Shown = 1;
          createBrowserRouter([{ path: '/', ${route} }]);`,
      });
      const { files: parts } = (await ask()).routers[0].routes![0];
      return parts.map(({ file, provides }) => [file, provides]);
    };
    const own = (...provides: string[]) => ['src/router.ts', provides];
    expect(await partsOf('Component: Page, loader')).toEqual([
      ['src/page.tsx', ['Component', 'loader']],
    ]);
    // The file that has it, not the one that passes it on.
    expect(await partsOf('Component: Named')).toEqual([
      ['src/helper.ts', ['Component']],
    ]);
    expect(await partsOf('Component: page.Page')).toEqual([
      ['src/helper.ts', ['Component']],
    ]);
    expect(await partsOf('Component: page.default')).toEqual([
      ['src/page.tsx', ['Component']],
    ]);
    expect(await partsOf('loader: api.load')).toEqual([
      ['src/api.ts', ['loader']],
    ]);
    expect(
      await partsOf(
        `loader, lazy: () => import('./page').then(m => ({ Component: m.default }))`
      )
    ).toEqual([['src/page.tsx', ['Component', 'loader']]]);
    for (const name of ['Local', 'Old', 'Shown', 'Outlet', 'router.Outlet']) {
      expect(await partsOf(`Component: ${name}`)).toEqual([own('Component')]);
    }
    expect(await partsOf('Component: wrap(Page), id: 1, title: 2')).toEqual([
      own('Component'),
    ]);
    // A module may give some and the route object the rest.
    expect(await partsOf(`lazy: () => import('./page'), loader`)).toEqual([
      ['src/page.tsx', ['Component', 'loader']],
    ]);
    expect(
      await partsOf(
        `lazy: () => import('./page').then(m => ({ ...m })), loader`
      )
    ).toEqual([['src/page.tsx', undefined]]);
    expect(await partsOf(`lazy: () => import('lithent')`)).toEqual([]);
    // `export *` does not pass on the default.
    expect(await partsOf(`lazy: () => import('./star')`)).toEqual([
      ['src/star.ts', ['action']],
    ]);
  });

  it('takes no array for a router in an app of routes.ts', async () => {
    const ask = framework({
      'src/routes.ts': `export default [${route('a', 'a.tsx')}];`,
      'src/a.tsx': PAGE,
      'src/menu.ts': `import type { RouteObject } from '@lithent/router';
        export const menu: RouteObject[] = [{ path: '/menu' }];`,
    });
    expect((await ask()).routers.map(({ source }) => source)).toEqual([
      'src/routes.ts',
    ]);
  });

  it('says which routers have their routes somewhere else', async () => {
    const ask = async (code: string) => {
      const { routers, gaps } = await app({
        'src/main.ts': `import * as lib from '@lithent/router';
import { createBrowserRouter, createMemoryRouter } from '@lithent/router';
import type { RouteObject } from '@lithent/router';
${code}`,
      })();
      return [routers.map(({ routes }) => routes![0].path), gaps];
    };
    const picked = 'const make = test ? createMemoryRouter : lib.createRouter;';
    await expect(ask(`${picked} make([{ path: '/b' }]);`)).rejects.toThrow(
      'src/main.ts:4: `createMemoryRouter` is not called with its routes here'
    );
    // Beside a router that can be read, the rest is an answer too.
    const plain = `createBrowserRouter([{ path: '/a' }]);`;
    expect(await ask(`${plain} ${picked}`)).toEqual([
      ['/a'],
      [
        'src/main.ts:4 `createMemoryRouter` is not called with its routes here',
        'src/main.ts:4 `lib.createRouter` is not called with its routes here',
      ],
    ]);
    expect(
      await ask(
        `${plain}\nconst make = list => lib.createRouter({ routes: list });`
      )
    ).toEqual([
      ['/a'],
      ['src/main.ts:5 `list` gets its routes from another function'],
    ]);
    // An array of the type has them, as far as the code can say.
    const typed = `const routes: RouteObject[] = [{ path: '/c' }];`;
    expect(await ask(`${plain} ${picked} ${typed}`)).toEqual([
      ['/a', '/c'],
      undefined,
    ]);
    // The same, read once: a function that gets the maker, and no router at all.
    expect(
      await ask(`const routes: RouteObject[] = [{ path: '/c' }];
createBrowserRouter(routes); make(createMemoryRouter);
export { createMemoryRouter as makeRouter };`)
    ).toEqual([
      ['/c'],
      [
        'src/main.ts:5 `createMemoryRouter` is not called with its routes here',
        'src/main.ts:6 `createMemoryRouter` is not called with its routes here',
      ],
    ]);
    expect(
      await ask(`const inner: RouteObject[] = [{ path: 'd' }];
        const routes: RouteObject[] = [{ path: '/c', children: inner }];`)
    ).toEqual([['/c'], undefined]);
    // Every router can be read, so an array for something else is none.
    expect(await ask(`${plain} createBrowserRouter([]); ${typed}`)).toEqual([
      ['/a'],
      undefined,
    ]);
    // Names that are no use of the function.
    expect(
      await ask(`${plain} let a: ReturnType<typeof createMemoryRouter>;
        type B = typeof createMemoryRouter; a.createMemoryRouter;
        const c = { createMemoryRouter: 1 }; export { createMemoryRouter };
        (createBrowserRouter as any)([{ path: '/d' }]);`)
    ).toEqual([['/a', '/d'], undefined]);
  });

  it('knows the routers by the functions of the package', async () => {
    const routersOf = async (code: string, more: Files = {}) => {
      const ask = app({
        'src/main.ts': `import * as lib from '@lithent/router';
          import { createMemoryHistory, createBrowserRouter, createRouter } from '@lithent/router';
          import type { RouteObject as Route } from '@lithent/router';
          import { a } from 'other';
          ${code}`,
        ...more,
      });
      return (await ask()).routers.map(({ routes }) => routes![0].path);
    };
    const plain = `createBrowserRouter([{ path: '/a' }]);`;
    expect(await routersOf(`createMemoryHistory(entries()); ${plain}`)).toEqual(
      ['/a']
    );
    expect(await routersOf(`createBrowserRouter(); ${plain}`)).toEqual(['/a']);
    expect(
      await routersOf(`lib['createHashRouter']([{ path: '/b' }]);`)
    ).toEqual(['/b']);
    expect(
      await routersOf(`(lib as any).make(routes); a.b(c); ${plain}`)
    ).toEqual(['/a']);
    // Another function calls the one that makes the router.
    expect(
      await routersOf(
        `connect(createBrowserRouter, [{ path: '/a' }]);
        recorder.connect(lib.createHashRouter, [{ path: '/b' }]);`
      )
    ).toEqual(['/a', '/b']);
    // Through a file of the app that passes the function on.
    for (const lib of [
      `export { createBrowserRouter as createHashRouter } from '@lithent/router';`,
      `import { createHashRouter } from '@lithent/router'; export { createHashRouter };`,
      `export * from '@lithent/router';`,
    ]) {
      expect(
        await routersOf(
          `import { createHashRouter } from './lib';
          createHashRouter([{ path: '/b' }]);`,
          { 'src/lib.ts': lib }
        )
      ).toEqual(['/b']);
    }
    await expect(
      routersOf(
        `import { createHashRouter } from './lib'; createHashRouter([{ path: '/b' }]);`,
        { 'src/lib.ts': 'export const createHashRouter = (a: unknown) => a;' }
      )
    ).rejects.toThrow('No routes found');
    // The same array as a router and inside another one.
    expect(
      await routersOf(`const shared = [{ path: 'b' }];
        createBrowserRouter([{ path: '/a', children: shared }]);
        lib.createMemoryRouter(shared);`)
    ).toEqual(['/a', '/b']);

    // By the type, when a function gives the routes on.
    for (const list of [
      `const list: Route[] = [{ path: '/a' }];`,
      `const list: readonly Route[] = [{ path: '/a' }];`,
      `const list: Array<Route> = [{ path: '/a' }];`,
      `const list: ReadonlyArray<Route> = [{ path: '/a' }];`,
      `const list = [{ path: '/a' }] satisfies Route[];`,
      `const list = [{ path: '/a' }] as Route[];`,
    ]) {
      const others = `let later: Route[]; const names: string[] = ['b']; const one: Route = { path: '/one' };
        const same = (given: Route[]) => { const copy: Route[] = given; return copy; };`;
      for (const make of [
        '(routes: Route[]) => createBrowserRouter(routes)',
        '({ routes }) => createBrowserRouter(routes)',
        '({ list: [routes = []] }) => { createBrowserRouter(routes); }',
        '(options: object) => createRouter(options)',
      ]) {
        expect(
          await routersOf(`const make = ${make}; ${list} ${others}`)
        ).toEqual(['/a']);
      }
    }
    const make = 'const make = routes => createBrowserRouter(routes);';
    await expect(
      routersOf(`${make} const list: Route[] = items();`)
    ).rejects.toThrow('`items()` is not written out');
    await expect(routersOf('createRouter({ history });')).rejects.toThrow(
      'gets its routes from another function'
    );
    await expect(routersOf('const list: string[] = [];')).rejects.toThrow(
      'No routes found'
    );
  });

  it('takes the basename from the calls that make the router', async () => {
    const pathOf = async (calls: string, target = '/shop/a') => {
      const ask = app({
        'src/routes.ts': `export const routes = [{ path: '/a' }, { path: '/shop/a' }];`,
        'src/main.ts': `import { createBrowserRouter, createHashRouter, createRouter } from '@lithent/router';
          import { createStaticHandler } from '@lithent/router/server';
          import { routes } from './routes';
          ${calls}`,
      });
      const { routers, gaps } = await ask(target);
      return gaps ? 'not known' : routers[0].path;
    };
    const options = (code: string) => `createBrowserRouter(routes, ${code});`;
    expect(await pathOf(options(`{ basename: 'shop/' }`))).toBe('/a');
    expect(await pathOf(options(`{ ...rest, basename: '/shop' }`))).toBe('/a');
    expect(await pathOf(options(`{ basename: '/shop', ...rest }`))).toBe(
      'not known'
    );
    expect(await pathOf(options('{ [key]: 1 }'))).toBe('not known');
    expect(await pathOf(options('make()'))).toBe('not known');
    expect(await pathOf(options('{ staleTime: 1 }'))).toBe('/shop/a');
    expect(await pathOf(options('{ basename: undefined }'))).toBe('/shop/a');
    expect(await pathOf(options('undefined'))).toBe('/shop/a');
    expect(
      await pathOf(`createRouter({ routes, history, basename: '/shop' });`)
    ).toBe('/a');
    expect(
      await pathOf(
        `lithent.connect(createBrowserRouter, routes, { basename: '/shop' });`
      )
    ).toBe('/a');
    // One of the two calls is enough, in either order.
    const calls = [
      'createStaticHandler(routes);',
      `createHashRouter(routes, { basename: '/shop' });`,
    ];
    const hash = 'http://localhost/x#/shop/a';
    expect(await pathOf(calls.join(''), hash)).toBe('/a');
    expect(await pathOf(calls.reverse().join(''), hash)).toBe('/a');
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
    for (const code of [
      `() => import('./page').then(pick)`,
      `() => import('./page').then(m => { if (m.x) return m; })`,
      `() => import('./page').then(m => {})`,
      `() => import('./page').catch(m => ({ default: m.Page }))`,
      `() => later(import('./page'))`,
      `() => import('./page').then(m => ({ ...m, meta: 1 }))`,
    ]) {
      expect([code, await lazy(code)]).toEqual([code, undefined]);
    }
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

  it('counts what runs with the router for every screen', async () => {
    const ask = app({
      'src/app.tsx': `${ROUTER}
        import { Shell } from './shell';
        import * as ui from './page';
        import { main } from './unused';
        import * as api from './api';
        import { load, save } from './load';
        import { style } from './style';
        import { log } from './log'; import { boot } from './boot';
        import { unused } from './unused';
        const Home = mount(() => <main log={1}><ui.Page /></main>);
        const later = async () => import('./later' + '');
        const nothing = () => unused();
        const router = createBrowserRouter([
          { path: '/', Component: Home, loader: ({ load }) => load(api.get({ save: 1 }).save) },
          { path: '/b', Component: Home, action: () => { const save = 1; return save; }, loader: later },
        ]);
        const { a } = log(router); const started = boot();
        export const App = () => <Shell><RouterProvider router={router} /></Shell>;
        const themed = style;
        export default themed;`,
      'src/main.tsx': `import { App } from './app';`,
      ...Object.fromEntries(
        [
          'shell',
          'page',
          'api',
          'load',
          'style',
          'log',
          'boot',
          'unused',
          'later',
        ].map(name => [`src/${name}.tsx`, ''])
      ),
    });
    const at = async (name: string) => uses(await ask(`src/${name}.tsx`));
    const all = ['/', '/b'];
    for (const name of ['shell', 'style', 'log', 'boot']) {
      expect([name, await at(name)]).toEqual([name, { 'src/app.tsx': all }]);
    }
    expect(await at('page')).toEqual({
      'src/app.tsx:14': ['/'],
      'src/app.tsx:15': ['/b'],
    });
    expect(await at('api')).toEqual({ 'src/app.tsx:14': ['/'] });
    expect(await at('later')).toEqual({ 'src/app.tsx:15': ['/b'] });
    // Names of the code itself that an import has too, and code nobody calls.
    expect(await at('load')).toEqual({});
    expect(await at('unused')).toEqual({});
  });

  it('names the tools it can, and the line of the others', async () => {
    const toolsOf = async (code: string) => {
      const ask = app({
        'src/router.ts': `${ROUTER} createBrowserRouter([{ path: '/', lazy: () => import('./page') }]);`,
        'src/page.ts': `import * as agent from 'lithent/agent';
import { registerAgentTool } from 'lithent/agent';
import { defineRouteAgent, other } from '@lithent/router/agent';
const base = [{ name: 'one' }];
${code}
export default 1;`,
      });
      return (await ask()).routers[0].routes![0].files[0].tools;
    };
    const line = ['(see line 5)'];
    expect(
      await toolsOf(`agent.agentAction({ name: 'a' }); other({ name: 'b' });
        registerAgentTool(bridge, { name: 'c' }); registerAgentTool(bridge); x.y({ name: 'd' });`)
    ).toEqual(['a', 'c']);
    expect(await toolsOf(`agent.agentAction({ name: name() });`)).toEqual(line);
    expect(await toolsOf(`agent.agentAction({ title: 'a' });`)).toEqual(line);
    expect(await toolsOf(`agent.agentAction(tool());`)).toEqual(line);
    const handle = (code: string) => toolsOf(`defineRouteAgent(${code});`);
    expect(await handle(`{ actions: [...base, { name: 'b' }] }`)).toEqual([
      'one',
      'b',
    ]);
    expect(await handle(`{ title: 'a' }`)).toBeUndefined();
    expect(await handle('{ ...rest }')).toEqual(line);
    expect(await handle('make()')).toEqual(line);
    expect(await handle('{ actions: make() }')).toEqual(line);
    expect(await handle('{ actions: [...make()] }')).toEqual(line);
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
      'node_modules/pkg/index.js': `${ROUTER} createBrowserRouter([{ path: '/package' }]);`,
      'packages/a/node_modules/b.js': `${ROUTER} createBrowserRouter([{ path: '/b' }]);`,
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
    ['an object spread', '[{ ...more() }]', 'more()'],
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

  it('stops at an array the code changes, also from another file', async () => {
    const stops = async (code: string, message: string, other = '') =>
      expect(
        app({
          'src/router.ts': `${ROUTER}${code} createBrowserRouter(routes);`,
          'src/other.ts': `import * as router from './router';
            import { routes, shared, last } from './router';
            ${other}`,
        })()
      ).rejects.toThrow(message);
    const array = `export const shared = { path: 'a' };
      export const routes = [{ path: '/', children: [shared] }];
      export { routes as last };`;
    const here = 'is changed at src/router.ts:3';
    await stops(`${array} routes.push({});`, here);
    await stops(`${array} routes[0].children!.push({});`, here);
    await stops(`${array} routes[1] = {};`, here);
    await stops(`${array} routes.find(a)!.children.push({});`, here);
    await stops(`${array} const all = routes; all.unshift({});`, here);
    await stops(`${array} shared.path = 'b';`, here);
    await stops(`${array} Object.assign(shared, more);`, here);
    const there = 'is changed at src/other.ts:3';
    await stops(array, there, 'routes.push({});');
    await stops(array, there, 'last.push({});');
    await stops(array, there, 'router.routes.push({});');
    await stops(array, there, `shared.path = 'b';`);
    await stops(
      `const paths = { a: '/a' }; paths.a = '/b'; const routes = [{ path: paths.a }];`,
      '`paths.a` is not written out'
    );
    await stops(`let routes = [];`, '`routes` is not written out');
    // An array on several lines: more than its `[` is quoted.
    await stops(
      `const routes = [
        { path: '/', lazy: () => import('./pages/home') },
        { path: '/a' },
      ]; routes.push({});`,
      "`[ { path: '/', lazy: () => import('./pages/home') }, { path:…` is changed at src/router.ts:4"
    );
  });

  it('stops at an array inside itself and at a lazy route of no file', async () => {
    const stops = async (code: string, message: string) =>
      expect(app({ 'src/router.ts': `${ROUTER}${code}` })()).rejects.toThrow(
        message
      );
    await stops(
      `const routes = [{ children: routes }]; createBrowserRouter(routes);`,
      '`routes` has itself inside'
    );
    await stops(
      `const a = b; const b = a; createBrowserRouter(a);`,
      '`a` is not written out'
    );
    await stops(
      `createBrowserRouter([{ lazy: () => pick(import('./a'), import('./b')) }]);`,
      'does not import one file'
    );
    await stops(
      `createBrowserRouter([{ lazy: () => import('./gone') }]);`,
      "`import('./gone')` names a file that was not found."
    );
    await stops(
      `createBrowserRouter([{ lazy: () => import('~/a') }]);`,
      `\`import('~/a')\` names a file that was not found${HINT}.`
    );
    const long = `make(${'a'.repeat(80)})`;
    await stops(
      `createBrowserRouter(${long});`,
      `\`${long.slice(0, 60)}…\` is not written out`
    );
  });

  it('stops at a router of the app, not at one beside it', async () => {
    const page = '<script type="module" src="/src/main.ts"></script>';
    const good = `${ROUTER}createBrowserRouter([{ path: '/' }]);`;
    const bad = `${ROUTER}createBrowserRouter(pages.map(toRoute));`;
    const beside = await app({
      'index.html': page,
      'src/main.ts': good,
      'play/render.ts': bad,
    })();
    expect(beside.routers.map(({ source }) => source)).toEqual([
      'src/main.ts:1',
    ]);
    expect(beside.gaps).toEqual([
      'play/render.ts:1 `pages.map(toRoute)` is not written out in the code',
    ]);
    const stops = async (files: Files, message: string) =>
      expect(app(files)()).rejects.toThrow(
        `Cannot read the routes at ${message}: \`pages.map(toRoute)\` is not`
      );
    await stops(
      { 'index.html': page, 'src/main.ts': bad, 'play/render.ts': good },
      'src/main.ts:1'
    );
    // Two routers of the app, and an app without a page: it may be either.
    await stops(
      {
        'index.html': page,
        'src/main.ts': `import './admin'; ${good}`,
        'src/admin.ts': bad,
      },
      'src/admin.ts:1'
    );
    await stops({ 'src/main.ts': good, 'src/admin.ts': bad }, 'src/admin.ts:1');

    // A story is told by its name, like a test, also without a page.
    const story = app({
      'src/main.ts': `import './link'; ${good}`,
      'src/link.ts': '',
      'src/a.stories.ts': `import './link'; ${bad}`,
      'src/b.stories.tsx': `import './link'; import './main'; ${good}`,
    });
    expect((await story()).routers.map(({ source }) => source)).toEqual([
      'src/main.ts:1',
    ]);
    expect((await story()).gaps).toBeUndefined();
    expect(uses(await story('src/link.ts'))).toEqual({ 'src/main.ts': ['/'] });
  });

  it('knows the names of loops, catch and switch', async () => {
    const ask = app({
      'src/router.tsx': `${ROUTER}import { one, two, three, four, five } from './names';
        const A = () => {
          for (const one of rows) use(one);
          for (let two = 0; two < 1; two++) use(two);
          try { go(); } catch (three) { use(three); }
          switch (a) { case 1: const four = 1; use(four); }
          return function five() { return five; };
        };
        createBrowserRouter([{ path: '/a', Component: A }, { path: '/b', Component: one }]);`,
      'src/names.ts': `export { one } from './one'; export { two } from './two';
        export { three } from './three'; export { four } from './four'; export { five } from './five';`,
      ...Object.fromEntries(
        ['one', 'two', 'three', 'four', 'five'].map(name => [
          `src/${name}.ts`,
          `export const ${name} = 1;`,
        ])
      ),
    });
    expect(uses(await ask('src/one.ts'))).toEqual({ 'src/one.ts': ['/b'] });
    for (const name of ['two', 'three', 'four', 'five']) {
      expect(uses(await ask(`src/${name}.ts`))).toEqual({});
    }
  });

  it('stops when no routes are found', async () => {
    await expect(app({ 'src/a.ts': '' })()).rejects.toThrow(
      /No routes found in .*There is no Vite config with lithentRouter\(\).*name it with --root/
    );
    const configured = app({
      'src/a.ts': '',
      'vite.config.mjs': 'export default {};',
    });
    await expect(
      describeRoutes({
        config: await resolveConfig(
          { root: configured.root, logLevel: 'silent' },
          'serve'
        ),
      })
    ).rejects.toThrow('The Vite config has no lithentRouter()');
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
