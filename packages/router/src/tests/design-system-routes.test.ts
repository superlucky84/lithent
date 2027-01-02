// @vitest-environment jsdom
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { resolveConfig } from 'vite';
import { describeRoutes } from '../vite';
import { formatRoutes } from '../cli';
import { enrichLayoutAudit, resolveScopedCssSource } from '../axtape';

const SHARED_DIR = resolve(__dirname, '../../../../createLithent/shared');
const SHARED_TOKENS_CSS = readFileSync(join(SHARED_DIR, 'tokens.css'), 'utf8');
const SHARED_LAYOUT_TSX = readFileSync(
  join(SHARED_DIR, 'ui/Layout.tsx'),
  'utf8'
);
const SHARED_LAYOUT_CSS = readFileSync(
  join(SHARED_DIR, 'ui/Layout.scoped.css'),
  'utf8'
);
const SHARED_UI_INDEX = readFileSync(join(SHARED_DIR, 'ui/index.ts'), 'utf8');

describe('Phase 7 — lithent-router routes Design System Manifest, Layer 2 reverse lookup & axtape layoutAudit attribution', () => {
  let root: string;

  const write = (file: string, code: string) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), code);
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'lithent-router-phase7-')));
    write('package.json', '{"type":"module"}');
  });

  afterEach(() => {
    delete (globalThis as Record<string, unknown>).__LITHENT_SCOPED_CSS_MAP__;
    rmSync(root, { recursive: true, force: true });
  });

  it('includes Design System Manifest in whole-app routes JSON and reverse-maps Layer 2 UI changes to affected screens', async () => {
    write('src/tokens.css', SHARED_TOKENS_CSS);
    write('src/ui/Layout.tsx', SHARED_LAYOUT_TSX);
    write('src/ui/Layout.scoped.css', SHARED_LAYOUT_CSS);
    write('src/ui/index.ts', SHARED_UI_INDEX);
    write(
      'src/routes/orders.tsx',
      `import { Stack, Row } from '../ui';
       export default function Orders() {
         return Stack({ gap: '4' }, [Row({ gap: '2' }, ['Orders'])]);
       }`
    );
    write(
      'src/routes/about.tsx',
      `export default function About() { return 'About'; }`
    );
    write(
      'src/router.ts',
      `import { createBrowserRouter } from '@lithent/router';
       import Orders from './routes/orders';
       import About from './routes/about';
       export const router = createBrowserRouter([
         { path: '/orders', Component: Orders },
         { path: '/about', Component: About },
       ]);`
    );

    const config = await resolveConfig(
      { root, configFile: false, logLevel: 'error' },
      'serve'
    );

    // 1. Whole-app JSON includes compact Design System Manifest (tokens + Stack/Row/Grid props)
    const whole = await describeRoutes({ config });
    expect(whole.designSystem).toBeDefined();
    expect(whole.designSystem!.tokens?.file).toBe('src/tokens.css');
    expect(whole.designSystem!.tokens?.variables['--space-3']).toBe('0.75rem');
    const compNames = whole.designSystem!.components.map(c => c.name).sort();
    expect(compNames).toEqual(['Grid', 'Row', 'Stack']);
    const stack = whole.designSystem!.components.find(c => c.name === 'Stack');
    expect(stack?.scopedCss).toBe('src/ui/Layout.scoped.css');
    expect(stack?.props.gap?.variants).toEqual([
      '0',
      '1',
      '2',
      '3',
      '4',
      '5',
      '6',
      '8',
    ]);

    // Human-readable text summary also lists Design system.
    const text = formatRoutes(whole);
    expect(text).toContain('Design system');
    expect(text).toContain('src/tokens.css');
    expect(text).toContain('Stack');

    // 2. Layer 2 reverse lookup: changing Layout.tsx or Layout.scoped.css maps ONLY to `/orders`.
    const byLayoutTsx = await describeRoutes({
      config,
      target: 'src/ui/Layout.tsx',
    });
    expect(byLayoutTsx.routers).toHaveLength(1);
    expect(byLayoutTsx.routers[0].uses).toEqual([
      { through: 'src/routes/orders.tsx', paths: ['/orders'] },
    ]);

    const byLayoutCss = await describeRoutes({
      config,
      target: 'src/ui/Layout.scoped.css',
    });
    expect(byLayoutCss.routers).toHaveLength(1);
    expect(byLayoutCss.routers[0].uses).toEqual([
      { through: 'src/routes/orders.tsx', paths: ['/orders'] },
    ]);
  });

  it('omits designSystem from whole-app report when project has no tokens.css or ui/ (0 noise on legacy apps)', async () => {
    write('src/page.ts', 'export default () => null;');
    write(
      'src/router.ts',
      `import { createBrowserRouter } from '@lithent/router';
       import Page from './page';
       createBrowserRouter([{ path: '/', Component: Page }]);`
    );

    const config = await resolveConfig(
      { root, configFile: false, logLevel: 'error' },
      'serve'
    );
    const whole = await describeRoutes({ config });
    expect(whole.designSystem).toBeUndefined();
  });

  it('attributes @axtape/core layoutAudit DOM overflow issues back to *.scoped.css via dev reverse map (no-op in prod)', () => {
    const scopeMap = {
      'data-l-ord12345': {
        scopeAttr: 'data-l-ord12345',
        cssFile: 'src/routes/Orders.scoped.css',
        componentFiles: ['src/routes/Orders.tsx'],
      },
      'data-l-lay99999': {
        scopeAttr: 'data-l-lay99999',
        cssFile: 'src/ui/Layout.scoped.css',
        componentFiles: ['src/ui/Layout.tsx'],
      },
    };
    (globalThis as Record<string, unknown>).__LITHENT_SCOPED_CSS_MAP__ =
      scopeMap;

    const section = document.createElement('section');
    section.setAttribute('data-l-ord12345', '');
    const innerText = document.createElement('span');
    section.appendChild(innerText);
    document.body.appendChild(section);

    // Direct element lookup & ancestor walk from inner child without its own scope attr.
    expect(resolveScopedCssSource(section)).toEqual([
      scopeMap['data-l-ord12345'],
    ]);
    expect(resolveScopedCssSource(innerText)).toEqual([
      scopeMap['data-l-ord12345'],
    ]);

    // Enrich @axtape/core layoutAudit issues from element, selector, and scopeAttr fields.
    const enriched = enrichLayoutAudit([
      {
        kind: 'overflow-x',
        element: innerText,
        selector: 'section.orders > span',
      },
      {
        kind: 'overlap',
        selector: '.stack[data-l-lay99999]',
      },
      {
        kind: 'unscoped',
        selector: '.external-widget',
      },
    ]);

    expect(enriched[0].scopedCss).toEqual([scopeMap['data-l-ord12345']]);
    expect(enriched[1].scopedCss).toEqual([scopeMap['data-l-lay99999']]);
    expect(enriched[2].scopedCss).toBeUndefined();

    // S-1: selector with class after scope attr, custom attributePrefix, and prototype key safety.
    expect(resolveScopedCssSource('data-l-ord12345.orders')).toEqual([
      scopeMap['data-l-ord12345'],
    ]);
    expect(resolveScopedCssSource('toString')).toEqual([]);
    expect(
      resolveScopedCssSource('data-s-custom1', {
        attributePrefix: 'data-s-',
        scopeMap: {
          'data-s-custom1': {
            scopeAttr: 'data-s-custom1',
            cssFile: 'src/Custom.scoped.css',
            componentFiles: ['src/Custom.tsx'],
          },
        },
      })
    ).toEqual([
      {
        scopeAttr: 'data-s-custom1',
        cssFile: 'src/Custom.scoped.css',
        componentFiles: ['src/Custom.tsx'],
      },
    ]);

    // Production guard: returns empty/unmodified in NODE_ENV=production.
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      expect(resolveScopedCssSource(section)).toEqual([]);
      const prodEnriched = enrichLayoutAudit([
        { kind: 'overflow-x', element: section },
      ]);
      expect(prodEnriched[0].scopedCss).toBeUndefined();
    } finally {
      process.env.NODE_ENV = prevEnv;
    }
  });

  it('dead-code-eliminates axtape scoped CSS reverse lookup in production browser bundles (C-1)', async () => {
    const { build } = await import('vite');
    const axtapeDist = resolve(__dirname, '../../dist/axtape.mjs');
    write(
      'src/prod-entry.ts',
      `import { resolveScopedCssSource, enrichLayoutAudit } from ${JSON.stringify(axtapeDist)};
       export const run = () => ({
         r: resolveScopedCssSource('data-l-ord12345'),
         e: enrichLayoutAudit([{ kind: 'overflow-x', scopeAttr: 'data-l-ord12345' }]),
       });`
    );

    const out = await build({
      root,
      mode: 'production',
      configFile: false,
      logLevel: 'silent',
      define: { 'process.env.NODE_ENV': '"production"' },
      build: {
        write: false,
        lib: {
          entry: join(root, 'src/prod-entry.ts'),
          formats: ['iife'],
          name: 'ProdCheck',
        },
        rolldownOptions: {
          external: ['lithent', 'lithent/agent'],
          output: { globals: { lithent: 'L', 'lithent/agent': 'LA' } },
        },
      },
    });
    const code = (Array.isArray(out) ? out : [out])
      .flatMap(res => ('output' in res ? res.output : []))
      .flatMap(item => (item.type === 'chunk' ? [item.code] : []))
      .join('\n');

    // Guard must compile to static production no-op so browser without `process` never fails open.
    expect(code).not.toContain('process.env?.NODE_ENV');
    expect(code).not.toContain('__LITHENT_SCOPED_CSS_MAP__');

    // Execute in a simulated browser scope where `process` is undefined and a global scope map exists.
    (globalThis as Record<string, unknown>).__LITHENT_SCOPED_CSS_MAP__ = {
      'data-l-ord12345': {
        scopeAttr: 'data-l-ord12345',
        cssFile: 'src/Orders.scoped.css',
        componentFiles: ['src/Orders.tsx'],
      },
    };
    const stubLithent = {
      Fragment: () => null,
      componentMap: new WeakMap(),
      getComponentKey: () => null,
      mount: (fn: unknown) => fn,
      mountCallback: () => {},
      nextTick: () => Promise.resolve(),
      updateCallback: () => {},
    };
    const stubAgent = { useAgentBridge: () => null };
    const runBundle = new Function(
      'process',
      'L',
      'LA',
      `${code}; return ProdCheck.run();`
    );
    const result = runBundle(undefined, stubLithent, stubAgent) as {
      r: unknown[];
      e: Array<{ scopedCss?: unknown }>;
    };
    expect(result.r).toEqual([]);
    expect(result.e[0].scopedCss).toBeUndefined();
  });

  it('discovers Design System Manifest from lithentRouter({ appDirectory }) plugin config without --app-dir (W-4)', async () => {
    const { default: lithentRouter } = await import('../vite');
    write('web/tokens.css', SHARED_TOKENS_CSS);
    write('web/ui/Layout.tsx', SHARED_LAYOUT_TSX);
    write('web/ui/Layout.scoped.css', SHARED_LAYOUT_CSS);
    write('web/root.tsx', 'export default () => null;');
    write(
      'web/routes/home.tsx',
      `import { Stack } from '../ui/Layout'; export default () => Stack({}, []);`
    );
    write(
      'web/routes.ts',
      `export default [{ path: '/', file: 'routes/home.tsx' }];`
    );

    const config = await resolveConfig(
      {
        root,
        configFile: false,
        logLevel: 'error',
        plugins: [lithentRouter({ appDirectory: 'web', typegen: false })],
      },
      'serve'
    );

    const whole = await describeRoutes({ config });
    expect(whole.designSystem?.tokens?.file).toBe('web/tokens.css');
    expect(whole.designSystem?.components.map(c => c.name).sort()).toEqual([
      'Grid',
      'Row',
      'Stack',
    ]);
  });
});
