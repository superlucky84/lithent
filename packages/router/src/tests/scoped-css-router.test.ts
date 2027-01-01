// @vitest-environment node
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { build, createLogger } from 'vite';
import type { Rolldown } from 'vite';
import { describe, expect, it } from 'vitest';
import lithentVitePlugin, {
  computeScopeAttribute,
} from '@lithent/lithent-vite';
import lithentRouter, { ROUTES_MODULE, screenSize } from '../vite';
import { app } from './routes-app';

/**
 * Phase 6 integration (`RQ-7`, `DC-8`–`DC-10`):
 * `@lithent/lithent-vite` `*.scoped.css` + `@lithent/router/vite` per-route
 * CSS code splitting + `screenSize()` (#188) accounting + 0B JS style runtime.
 */
describe('@lithent/router + auto-scoped CSS chunking and screenSize()', () => {
  it('splits *.scoped.css per route, keeps Light DOM JS style runtime at 0B, and reports scoped CSS in screenSize()', async () => {
    const pad = (seed: string, n: number) =>
      Array.from(
        { length: n },
        (_, i) => `.${seed}-${i} { content: "${seed}${i}"; }`
      ).join('\n');

    const fixture = app({
      'node_modules/@lithent/router/index.js':
        'export const createBrowserRouter = routes => (globalThis.routes = routes);',
      'node_modules/lithent/package.json': JSON.stringify({
        name: 'lithent',
        type: 'module',
        exports: {
          '.': './index.js',
          './jsx-runtime': './jsx-runtime.js',
          './jsx-dev-runtime': './jsx-runtime.js',
        },
      }),
      'node_modules/lithent/index.js':
        'export const h = (t, p, ...c) => ({ t, p, c }); export const Fragment = Symbol("F");',
      'node_modules/lithent/jsx-runtime.js':
        'export const jsx = (t, p) => ({ t, p }); export const jsxs = jsx; export const jsxDEV = jsx; export const Fragment = Symbol("F");',
      'src/tokens.css': ':root { --brand: #0064ff; }',
      'src/root.tsx': `import './tokens.css';
        export default function Root() { return <main class="shell" />; }`,
      'src/routes/home.scoped.css': `.home-hero { color: var(--brand); }\n${pad('home', 12)}`,
      'src/routes/home.tsx': `import './home.scoped.css';
        export default function Home() { return <section class="home-hero">Home</section>; }`,
      'src/routes/orders.scoped.css': `.orders-grid { display: grid; }\n${pad('order', 40)}`,
      'src/routes/orders.tsx': `import './orders.scoped.css';
        export default function Orders() { return <section class="orders-grid">Orders</section>; }`,
      'src/routes.ts': `export default [
        { index: true, file: 'routes/home.tsx' },
        { path: 'orders', file: 'routes/orders.tsx' },
      ];`,
      'src/main.ts': `import routes from '${ROUTES_MODULE}'; globalThis.routes = routes;`,
    });

    const logs: string[] = [];
    const output = (await build({
      root: fixture.root,
      mode: 'production',
      configFile: false,
      logLevel: 'silent',
      customLogger: {
        ...createLogger('silent'),
        info: text => void logs.push(stripVTControlCharacters(text)),
      },
      plugins: [
        lithentVitePlugin({ devtoolsInProd: false }),
        lithentRouter({ typegen: false }),
        screenSize(),
      ],
      build: {
        manifest: true,
        cssCodeSplit: true,
        rolldownOptions: { input: join(fixture.root, 'src/main.ts') },
      },
    })) as Rolldown.RolldownOutput;

    const chunks = output.output.filter(
      (o): o is Rolldown.OutputChunk => o.type === 'chunk'
    );
    const cssAssets = output.output.filter(
      (o): o is Rolldown.OutputAsset =>
        o.type === 'asset' && o.fileName.endsWith('.css')
    );

    const homeAttr = computeScopeAttribute(
      join(fixture.root, 'src/routes/home.scoped.css'),
      fixture.root
    );
    const ordersAttr = computeScopeAttribute(
      join(fixture.root, 'src/routes/orders.scoped.css'),
      fixture.root
    );

    // Home and Orders CSS are split into separate CSS assets.
    const homeCss = cssAssets.find(a =>
      String(a.source).includes(`.home-hero:where([${homeAttr}])`)
    );
    const ordersCss = cssAssets.find(a =>
      String(a.source).includes(`.orders-grid:where([${ordersAttr}])`)
    );
    expect(homeCss).toBeDefined();
    expect(ordersCss).toBeDefined();
    expect(homeCss!.fileName).not.toBe(ordersCss!.fileName);
    expect(String(homeCss!.source)).not.toContain('.orders-grid');
    expect(String(ordersCss!.source)).not.toContain('.home-hero');

    // Light DOM production chunks carry 0B style runtime.
    const allJs = chunks.map(c => c.code).join('\n');
    expect(allJs).toContain(homeAttr);
    expect(allJs).toContain(ordersAttr);
    expect(allJs).not.toContain('createScopeRef');
    expect(allJs).not.toContain('adoptedStyleSheets');

    // screenSize() prints both `/` and `/orders`, with `/orders` larger due to its route CSS.
    const report = logs.join('\n');
    expect(report).toContain('/');
    expect(report).toContain('/orders');
  });
});
