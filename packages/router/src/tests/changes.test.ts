// What the code of an app does with its route objects (docs/ax-dx DC-4): the
// routes that are written are only right while nothing changes them.
import { describe, expect, it } from 'vitest';
import { app } from './routes-app';

const ROUTER = `import { createBrowserRouter, matchRoutes } from '@lithent/router';\n`;
/** On line 2; the code of a test starts on line 3. */
const ROUTES = `export const routes = [{ path: '/', Component: Home, loader, children: [{ path: 'a' }] }];\n`;

/** The answer for an app that does this with its routes. */
const ask = (code: string, other = '') =>
  app({
    'src/router.ts': `${ROUTER}${ROUTES}${code}\nexport const router = createBrowserRouter(routes);`,
    'src/other.ts': other,
  })();

describe('stops where the routes are changed', () => {
  it.each([
    // The array and its parts.
    'routes.push({});',
    'routes.length = 0;',
    'routes[i] = {};',
    `routes[0]['path'] = '/b';`,
    'routes[0].children!.push({});',
    '(routes as any[])[0].children.push({});',
    'routes.at(-1)?.children?.pop();',
    'routes[0].index ||= true;',
    'delete routes[0].loader;',
    '[routes[0].path] = names;',
    '[routes[0].path = "/"] = names;',
    '({ path: routes[0].path } = other);',
    '({ path: routes[0].path = "/" } = other);',
    'for (routes[0].path of names) go();',
    'Object.assign(routes[0], more);',
    'Object.defineProperty(routes[0], "path", {});',
    // Loops and callbacks.
    `for (const route of routes) route.path = '/app' + route.path;`,
    `for (const { children } of routes) children?.push({});`,
    `for (const [, route] of routes.entries()) route.loader = guard;`,
    `for (const [, route] of Object.entries(routes)) route.loader = guard;`,
    'routes.forEach(route => { route.loader = guard; });',
    'routes.forEach((_, i, all) => { all[i] = {}; });',
    'routes.map(function (route) { delete route.loader; });',
    'routes.filter(a).forEach(route => route.children.pop());',
    'routes.filter(a)[0].children = [];',
    'routes.map(route => route)[0].children = [];',
    'routes.map(route => { return { route }; })[0].route.path = "/b";',
    'routes.reduce((all, route) => { route.path = "/b"; return all; }, 0);',
    'routes.reduce((first, route) => { first.path = "/b"; return first; });',
    `const change = route => { route.path = '/b'; }; routes.forEach(change);`,
    // Other names.
    `const found = routes.find(a); found.children.push({});`,
    `const { children } = routes[0]; children.push({});`,
    `const { children: below = [] } = routes[0]; below.push({});`,
    `const [first, ...rest] = routes; first.path = '/b';`,
    `const [first, ...rest] = routes; rest[0].path = '/b';`,
    `const { path, ...rest } = routes[0]; rest.children.push({});`,
    'let list; list = routes; list.push({});',
    'let list; ({ all: list } = { all: routes }); list.push({});',
    'const all = [...routes]; all[0].path = "/b";',
    'const all = [].concat(routes); all[0].path = "/b";',
    'const menu = []; menu.push(...routes); menu[0].path = "/b";',
    'const app = {}; app.routes = routes; app.routes.push({});',
    'const app = { routes }; app.routes.push({});',
    'const app = { ...routes[0] }; app.children.push({});',
    'const byPath = new Map(routes.map(r => [r.path, r])); byPath.get("/").children.push({});',
    'const all = isDev ? routes : []; all[0].path = "/b";',
    'const all = saved || routes; all[0].path = "/b";',
    'const frozen = Object.freeze(routes); frozen[0].path = "/b";',
    'const [{ route }] = matchRoutes(routes, "/"); route.children = [];',
    // In a new array or object.
    `const menu = routes.map(route => ({ route, title: 1 })); menu[0].route.path = '/b';`,
    `const app = { all: [routes] }; app.all[0].push({});`,
    `const [{ all }] = [{ all: routes }]; all.push({});`,
    `[routes].flat()[0].path = '/b';`,
    `[[routes[0]]].flat()[0].path = '/b';`,
    `routes.flatMap(r => [r, ...r.children]).forEach(r => { r.path = '/b'; });`,
    `routes.reduce((all, r) => [...all, r], [])[0].path = '/b';`,
    `routes.reduce((all, r) => { all.push(r); return all; }, [])[0].path = '/b';`,
    `Object.fromEntries(routes.map(r => [r.path, r])).a.path = '/b';`,
    `Object.values({ a: routes[0] })[0].path = '/b';`,
    `new Set(routes).forEach(route => { route.path = '/b'; });`,
    `Array.from(routes, route => { route.path = '/b'; });`,
    `Array.of(routes)[0].push({});`,
    `const groups = {}; for (const route of routes) groups[route.id].push(route); groups.a[0].path = '/b';`,
    `const app = {}; Object.assign(app, { routes }); app.routes.push({});`,
    '[routes].filter(Boolean)[0].push({});',
    '[routes].flat()[0].path = "/b";',
    '[[routes]].flat()[0].push({});',
    'const list = [...rows, routes]; list[2].push({});',
    'const by = { [key]: routes }; by.main.push({});',
    'const by = { main: routes }; by[key].push({});',
    'const by = { main: routes }; const { [key]: list } = by; list.push({});',
    'routes.reduce((one, two) => { one.path = ""; return two; });',
    // Functions.
    `const add = list => { list.push({}); }; add(routes);`,
    'add(routes); function add(list) { list.push({}); }',
    'add(1, routes[0]); function add(n, { children }) { children.push({}); }',
    'add(...routes); function add(one, two) { two.path = "/b"; }',
    'add(1, routes); function add(...all) { all[1].push({}); }',
    'const add = (list, ...more) => list.push({}); add(routes, 1);',
    'function add(list = routes) { list.push({}); }',
    '(() => routes)().push({});',
    'go().then(() => routes).then(list => list.push({}));',
    '(list => list.push({}))(routes);',
    'const all = () => routes; all().push({});',
    'function all() { return routes; } all().push({});',
    'const all = async () => routes; all().then(list => list.push({}));',
    'const all = async () => routes; const go = async () => { (await all()).push({}); };',
    'const add = one; const one = two; function two(list) { list.push({}); } add(routes);',
  ])('%s', async code => {
    await expect(ask(code)).rejects.toThrow('is changed at src/router.ts:3.');
  });

  it('in another file', async () => {
    const there = (code: string, more: string, line = 1) =>
      expect(ask(more, code)).rejects.toThrow(
        `is changed at src/other.ts:${line}.`
      );
    await there(
      'export const add = list => list.push({});',
      `import { add } from './other'; add(routes);`
    );
    await there(
      'export default function (list) { list.push({}); }',
      `import add from './other'; add(routes);`
    );
    await there(
      `import { routes } from './router';\nfor (const route of routes) route.path = '';`,
      '',
      2
    );
    await there(
      `import { all } from './router'; all().push({});`,
      'export const all = () => routes;'
    );
    await there(
      `import all from './router'; all.push({});`,
      'export default routes;'
    );
    await there(
      `import all from './router'; all().push({});`,
      'export default function () { return routes; }'
    );
    await there(
      `import * as router from './router'; router.all()[0].children = [];`,
      'const own = () => routes; export { own as all };'
    );
    // An array that is an export of its own.
    await expect(
      app({
        'src/routes.ts': `export default [{ path: '/' }];`,
        'src/router.ts': `${ROUTER}import routes from './routes'; createBrowserRouter(routes);`,
        'src/other.ts': `import list from './routes';\nlist.push({});`,
      })()
    ).rejects.toThrow('is changed at src/other.ts:2.');
  });
});

describe('says where the routes go to code that may change them', () => {
  it.each([
    ['register(routes);'],
    ['app.use(1, routes);', 'app.use(1, routes)'],
    ['new App(routes);', 'new App(routes)'],
    ['window.routes = routes;'],
    ['routes.forEach(register);'],
    ['const all = useMemo(() => routes);', 'useMemo(() => routes)'],
    ['const all = () => routes; register(all);', 'register(all)'],
    ['const api = { all: () => routes };', 'all: () => routes'],
    ['class App { routes = routes }', 'routes = routes'],
    ['const run = fn => fn(routes);', 'fn(routes)'],
    ['tag`${routes}`;', 'tag`${routes}`'],
    ['routes[name]();'],
    ['const all = [...routes]; register(all);', 'register(all)'],
    ['const menu = [{ routes }]; register(menu);', 'register(menu)'],
    ['const deep = list => deep([list]); deep(routes);', 'deep([list])'],
    ['for (const route of routes) register(route);', 'register(route)'],
    [
      'const { children } = routes[0]; register(children);',
      'register(children)',
    ],
  ])('%s', async (code, quote = code.replace(/;$/, '')) => {
    expect((await ask(code)).gaps).toEqual([
      `src/router.ts:3 \`${quote}\` gets the routes, and may change them`,
    ]);
  });
});

describe('answers when the routes are only read', () => {
  it.each([
    '',
    'const paths = routes.map(route => route.path); register(paths);',
    'const paths = routes.map(({ path }) => path); register(paths);',
    'for (const route of routes) register(route.path, route.loader);',
    'for (const [i] of routes.entries()) register(i);',
    'if (routes.length > 1 && routes[0]) register(routes.length);',
    'console.log(routes, JSON.stringify(routes), Object.keys(routes[0]));',
    'const hit = matchRoutes(routes, location.pathname); if (hit) go();',
    'const all = [...routes, {}]; all.push({}); all.sort();',
    'const copy = { ...routes[0] }; copy.path = "/b";',
    'const copy = routes.slice(); copy.reverse(); copy.length = 0;',
    `const groups = {}; for (const route of routes) { groups[route.id] ??= []; groups[route.id].push(route); }`,
    `const menu = routes.map(route => ({ route, title: 'a' })); menu.push({}); for (const { title } of menu) register(title, menu[0].title);`,
    `const flat = list => list.flatMap(r => [r, ...flat(r.children || [])]); register(flat(routes).length);`,
    `let all = []; for (const route of routes) all = [...all, route]; all.push({});`,
    'const all = routes.reduce((all, { path }) => { all.push(path); return all; }, []);',
    'rows.forEach(() => routes); routes.some(route => route);',
    'let current; current = routes[0]; if (!routes[0]) go();',
    'console.log(`${routes}`, { first: routes[0] });',
    'for (const child of routes[0].children) console.log(child);',
    'const all = () => routes; if (all) go(typeof all); export { all };',
    // Something beside them in the same list or object.
    'const sets = [{ routes, seen: [] }].filter(Boolean); sets[0].seen.push(1);',
    'const sets = [[{ routes, seen: [] }]].flat(); sets[0].seen.push(1);',
    'const [, rows] = [routes, []]; rows.push(1);',
    'const box = { rows: [] }; box.routes = routes; box.rows.push(1);',
    'const box = Object.assign({ routes, rows: [] }, more); box.rows.push(1);',
    // What the answer does not tell.
    `routes[0].title = 'Home'; routes[0].handle.title = 'Home';`,
    'for (const route of routes) { route.id = "a"; }',
    // Other values of the same name.
    'const add = routes => { routes.push({}); }; add([]);',
    'function add(all) { const routes = []; routes.push(all); }',
    'for (const routes of others) routes.push({});',
    'try { go(); } catch (routes) { routes.push({}); }',
    'switch (a) { case 1: const routes = []; routes.push({}); }',
    'const other = { routes: [] }; other.routes.push({});',
    'type Routes = typeof routes;',
    // Functions that get them and only read.
    'const count = list => list.length; register(count(routes));',
    'const find = (list, path) => list.find(r => r.path === path); if (find(routes)) go();',
    'count(1, routes); function count(n) { return n; }',
    'const walk = list => { for (const { children } of list) walk(children); }; walk(routes);',
    'const all = () => routes; if (all().length) go();',
    'routes.filter(Boolean).some(route => route.index);',
    'const { path } = routes[0]; register(path);',
  ])('%s', async code => {
    const report = await ask(code);
    expect(report.gaps).toBeUndefined();
    expect(report.routers).toHaveLength(1);
    expect(report.routers[0].routes![0]).toMatchObject({
      path: '/',
      files: [{ provides: ['Component', 'loader'] }],
      children: [{ path: '/a' }],
    });
  });

  it('beside another export', async () => {
    const report = await ask(
      `export const rows = []; export const count = rows => rows.length;
      count(routes);`,
      `import * as router from './router'; import { rows, count } from './router';
      rows.push(1); router.rows.push(1); router.count.calls = 1;`
    );
    expect(report.gaps).toBeUndefined();
    expect(report.routers).toHaveLength(1);
  });

  it('gives them to a component', async () => {
    const report = await app({
      'src/app.tsx': `import { createBrowserRouter, RouterProvider } from '@lithent/router';
        const routes = [{ path: '/' }];
        const router = createBrowserRouter(routes);
        export const App = () => <main><Menu routes={routes} {...routes[0]} />{routes.map(route => <a href={route.path}>{route.path}</a>)}</main>;`,
    })();
    expect(report.gaps).toBeUndefined();
  });
});

it('does not read a value of an object that the code changes', async () => {
  const paths = (code: string) =>
    app({
      'src/router.ts': `${ROUTER}const paths = { a: '/a' }; ${code}
        createBrowserRouter([{ path: paths.a }]);`,
    })();
  await expect(paths(`paths.a = '/b';`)).rejects.toThrow('`paths.a` is not');
  await expect(
    paths(`const change = all => { all.a = '/b'; }; change(paths);`)
  ).rejects.toThrow('`paths.a` is not');
  expect((await paths('register(paths);')).routers).toHaveLength(1);

  const options = await app({
    'src/router.ts': `${ROUTER}const options = { basename: '/app' };
      options.basename = '/b';
      createBrowserRouter([{ path: '/a' }], options);`,
  })('/a');
  expect(options.gaps).toEqual([
    'src/router.ts:4 may have a basename that is not written out in the code: give the address without it',
  ]);
});
