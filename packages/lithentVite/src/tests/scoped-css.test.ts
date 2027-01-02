import {
  mkdirSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { build, type Rollup } from 'vite';
import { lithentVitePlugin } from '../plugin';
import {
  collectScopedCssSpecifiers,
  computeScopeAttribute,
  scopeCss,
  transformScopedJsx,
  type ScopedCssMapEntry,
} from '../scopedCss';

describe('scopeCss (DC-9, DC-11)', () => {
  const attr = 'data-l-a1b2c3d4';

  it('rewrites local selectors with zero-specificity :where([data-l-<hash>])', () => {
    const { code } = scopeCss(
      `
      .card { display: grid; gap: var(--space-3); }
      .card > h2 + p { margin: 0; }
      button.primary[data-tone="active"]:hover::before { content: ""; }
      `,
      attr
    );

    expect(code).toContain(`.card:where([${attr}])`);
    expect(code).toContain(
      `.card:where([${attr}]) > h2:where([${attr}]) + p:where([${attr}])`
    );
    // Pseudo-elements remain after :where([data-l-<hash>]).
    expect(code).toMatch(
      new RegExp(
        `button\\.primary\\[data-tone=["']?active["']?\\]:hover:where\\(\\[${attr}\\]\\)::?before`
      )
    );
  });

  it('preserves CSS Nesting (&), @media, @container, @keyframes, :host and :root', () => {
    const { code } = scopeCss(
      `
      :root { --x: 1; }
      :host { display: block; }
      :host(.active) .inner { color: green; }
      .card {
        display: grid;
        &:hover { border-color: var(--accent); }
        &::after { content: "x"; }
        & > .title { font-weight: 700; }
        @container (min-width: 480px) { grid-template-columns: 1fr auto; }
      }
      @media (min-width: 600px) { .card > p { font-size: 1rem; } }
      @keyframes spin { from { transform: rotate(0); } to { transform: rotate(360deg); } }
      `,
      attr
    );

    expect(code).toContain(':root {');
    expect(code).not.toContain(`:root:where([${attr}])`);
    expect(code).not.toContain(`:host:where([${attr}])`);
    expect(code).toContain(`.inner:where([${attr}])`);
    expect(code).toContain(`.card:where([${attr}])`);
    expect(code).toContain('&:hover');
    expect(code).not.toContain(`&:hover:where([${attr}])`);
    expect(code).toContain(`& > .title:where([${attr}])`);
    expect(code).toMatch(
      /@container\s*\((?:min-width:\s*480px|width\s*>=\s*480px)\)/
    );
    expect(code).toContain('@keyframes spin');
  });

  it('handles :has(), :is(), and :not() without inverting scope attribute', () => {
    const { code } = scopeCss(
      `
      .box:has(> img) { gap: 8px; }
      .btn:not(.disabled) { opacity: 1; }
      :not(.disabled) { cursor: pointer; }
      :is(.a, .b) { color: blue; }
      `,
      attr
    );

    expect(code).toContain(
      `.box:has( > img:where([${attr}])):where([${attr}])`
    );
    expect(code).toContain(`.btn:not(.disabled):where([${attr}])`);
    expect(code).toContain(`:not(.disabled):where([${attr}])`);
    expect(code).toContain(`:is(.a, .b):where([${attr}])`);
  });

  it('unwraps :global(...) for innerHTML descendants, selector lists, ancestor matching and nested rules', () => {
    const { code } = scopeCss(
      `
      .prose :global(h2) { margin-top: 1rem; }
      .prose :global(h2, h3) { font-weight: 700; }
      .prose :global(pre > code.hl) { font-family: monospace; }
      :global([data-density="compact"]) .card { padding: 4px; }
      .card:global(.open) { opacity: 1; }
      :global(.bare-leak) { color: red; }
      .prose { & :global(blockquote) { border-left: 2px solid; } }
      `,
      attr
    );

    expect(code).toContain(`.prose:where([${attr}]) h2`);
    expect(code).toContain(`.prose:where([${attr}]) :is(h2, h3)`);
    expect(code).toContain(`.prose:where([${attr}]) pre > code.hl`);
    expect(code).not.toContain(`h2:where([${attr}])`);
    expect(code).toMatch(
      new RegExp(
        `\\[data-density=["']?compact["']?\\] \\.card:where\\(\\[${attr}\\]\\)`
      )
    );
    expect(code).toContain(`.card.open:where([${attr}])`);
    expect(code).toContain('.bare-leak {');
    expect(code).not.toContain(`.bare-leak:where([${attr}])`);
    expect(code).toContain('& blockquote');
  });

  it('preserves standalone pseudo-elements like ::slotted(), ::part(), and ::backdrop without host scope attr', () => {
    const { code } = scopeCss(
      `
      ::slotted(.item) { padding: 4px; }
      ::part(action) { color: blue; }
      ::backdrop { background: rgba(0, 0, 0, 0.5); }
      .card::before { content: ""; }
      `,
      attr
    );

    expect(code).toContain('::slotted(.item)');
    expect(code).not.toContain(`:where([${attr}])::slotted`);
    expect(code).toContain('::part(action)');
    expect(code).not.toContain(`:where([${attr}])::part`);
    expect(code).toContain('::backdrop');
    expect(code).not.toContain(`:where([${attr}])::backdrop`);
    expect(code).toMatch(
      new RegExp(`\\.card:where\\(\\[${attr}\\]\\)::?before`)
    );
  });
});

describe('transformScopedJsx (DC-8, DC-9, DC-10)', () => {
  it('tags intrinsic HTML/SVG JSX tags across multi-component files while skipping custom components and Fragments', () => {
    const attr = 'data-l-12345678';
    const source = `
import './Tabs.scoped.css';
import { Child } from './Child';

const renderIcon = () => <svg><path d="M0 0" /></svg>;

export const Tab = ({ label }: { label: string }) => (
  <>
    <button class="tab">{label}</button>
    <Child />
    <ui.Badge />
  </>
);

export const Tabs = (props: Record<string, unknown>) => (
  <section {...props}>
    {renderIcon()}
    <Tab label="A" />
  </section>
);
`;
    const res = transformScopedJsx(source, '/app/src/Tabs.tsx', [
      {
        specifier: './Tabs.scoped.css',
        cssFile: '/app/src/Tabs.scoped.css',
        scopeAttr: attr,
      },
    ]);

    expect(res?.transformed).toBe(true);
    expect(res?.code).toContain(`<svg ${attr}="">`);
    expect(res?.code).toContain(`<path d="M0 0" ${attr}=""/>`);
    expect(res?.code).toContain(`<button class="tab" ${attr}="">`);
    // Placed after spread so spread cannot wipe out scope attribute.
    expect(res?.code).toContain(`<section {...props} ${attr}="">`);
    // Custom components & Fragments untouched (true donut scoping).
    expect(res?.code).toContain('<Child />');
    expect(res?.code).toContain('<ui.Badge />');
    expect(res?.code).toContain('<Tab label="A" />');
    expect(res?.code).not.toContain('lithent/element/scoped');
  });

  it('tags intrinsic fTags.<tag>(...) and h("<tag>", ...) calls for promoted lithent/live routes', () => {
    const attr = 'data-l-live0001';
    const source = `
import './overview.scoped.css';
import { fTags } from 'lithent/ftags';
import { h } from 'lithent';

export const View = () =>
  fTags.article(
    { class: 'card' },
    fTags.h2('Orders'),
    fTags.br(),
    h('p', { class: 'sub' }, 'ok'),
    h('span', null, 'x'),
    h(CustomComp, { a: 1 })
  );
`;
    const res = transformScopedJsx(source, '/app/routes/overview.tsx', [
      {
        specifier: './overview.scoped.css',
        cssFile: '/app/routes/overview.scoped.css',
        scopeAttr: attr,
      },
    ]);

    expect(res?.transformed).toBe(true);
    expect(res?.code).toContain(`{ class: 'card', "${attr}": "" }`);
    expect(res?.code).toContain(`fTags.h2({ "${attr}": "" }, 'Orders')`);
    expect(res?.code).toContain(`fTags.br({ "${attr}": "" })`);
    expect(res?.code).toContain(
      `h('p', { class: 'sub', "${attr}": "" }, 'ok')`
    );
    expect(res?.code).toContain(`h('span', { "${attr}": "" }, 'x')`);
    // Non-intrinsic component call untouched.
    expect(res?.code).toContain('h(CustomComp, { a: 1 })');
  });

  it('emits lazy Shadow DOM ref helpers only when shadow mode is enabled', () => {
    const attr = 'data-l-shad0001';
    const source = `
import './Card.scoped.css';
export const Card = (props: Record<string, unknown>) => (
  <>
    <article class="card"><h2>Title</h2></article>
    <div ref={myRef} />
    <section {...props} />
  </>
);
`;
    const res = transformScopedJsx(
      source,
      '/app/src/Card.tsx',
      [
        {
          specifier: './Card.scoped.css',
          cssFile: '/app/src/Card.scoped.css',
          scopeAttr: attr,
        },
      ],
      { shadow: 'only' }
    );

    expect(res?.code).toContain('from "lithent/element/scoped"');
    expect(res?.code).toContain(
      'import __lithentScopedCss_0 from "./Card.scoped.css?inline";'
    );
    expect(res?.code).not.toContain("import './Card.scoped.css';");
    expect(res?.code).toContain('ref={__lithentScopeRef}');
    expect(res?.code).toContain(
      'ref={__lithentMergeScopeRef(myRef, __lithentScopeStyles)}'
    );
    expect(res?.code).toContain(
      '{...__lithentWithScopeRef(props, __lithentScopeStyles)}'
    );
    // Inner <h2> is child of <article> so only root <article> gets ref.
    expect(res?.code).toContain(`<h2 ${attr}="">Title</h2>`);
  });

  it('ignores non-side-effect and ?inline/?raw/?url imports during specifier collection', () => {
    const source = `
import './Real.scoped.css';
import cssText from './Inline.scoped.css?inline';
import rawCss from './Raw.scoped.css?raw';
import cssUrl from './Url.scoped.css?url';
import valueImport from './Value.scoped.css';
import './QueryInline.scoped.css?inline';
export const meta = { cssText, rawCss, cssUrl, valueImport };
`;
    const found = collectScopedCssSpecifiers(source);
    expect(found.map(f => f.specifier)).toEqual(['./Real.scoped.css']);
  });

  it('handles multi-spread, mixed ref+spread, non-expression ref, and root fTags/h() in Shadow DOM mode', () => {
    const attr = 'data-l-edge0001';
    const source = `
import './Edge.scoped.css';
import { fTags } from 'lithent/ftags';
import { h } from 'lithent';

export const MultiSpread = (a: Record<string, unknown>, b: Record<string, unknown>) => (
  <>
    <div {...a} {...b} />
    <div ref={r1} {...a} />
    <div {...a} ref={r2} />
    {fTags.article({ class: 'card' }, fTags.p('inner'))}
    {fTags.div({ ref: r3, ...a }, 'mix')}
    {h('section', null, h('span', {}, 'nested'))}
    {h('aside', a)}
  </>
);
`;
    const res = transformScopedJsx(
      source,
      '/app/src/Edge.tsx',
      [
        {
          specifier: './Edge.scoped.css',
          cssFile: '/app/src/Edge.scoped.css',
          scopeAttr: attr,
        },
      ],
      { shadow: 'only' }
    );

    expect(res?.code).toContain(
      '{...__lithentWithScopeRef(a, __lithentScopeStyles)} {...__lithentWithScopeRef(b, __lithentScopeStyles, true)}'
    );
    expect(res?.code).toContain(
      'ref={__lithentMergeScopeRef(r1, __lithentScopeStyles)} {...__lithentWithScopeRef(a, __lithentScopeStyles, true)}'
    );
    expect(res?.code).toContain(
      '{...a} ref={__lithentMergeScopeRef(r2, __lithentScopeStyles)}'
    );
    // Root fTags / h() attach Shadow DOM ref, nested children do not.
    expect(res?.code).toContain(
      `fTags.article({ class: 'card', "${attr}": "", ref: __lithentScopeRef }, fTags.p({ "${attr}": "" }, 'inner'))`
    );
    expect(res?.code).toContain(
      `fTags.div({ ref: __lithentMergeScopeRef(r3, __lithentScopeStyles), ...__lithentWithScopeRef(a, __lithentScopeStyles, true), "${attr}": "" }, 'mix')`
    );
    expect(res?.code).toContain(
      `h('section', { "${attr}": "", ref: __lithentScopeRef }, h('span', { "${attr}": "" }, 'nested'))`
    );
    expect(res?.code).toContain(
      `h('aside', { ...__lithentWithScopeRef(a, __lithentScopeStyles), "${attr}": "" })`
    );

    // Non-expression ref must not emit an empty `import {  } from "lithent/element/scoped"`.
    const nonExpr = transformScopedJsx(
      `import './Edge.scoped.css';\nexport const X = () => <div ref="literal" />;`,
      '/app/src/NonExpr.tsx',
      [
        {
          specifier: './Edge.scoped.css',
          cssFile: '/app/src/Edge.scoped.css',
          scopeAttr: attr,
        },
      ],
      { shadow: 'only' }
    );
    expect(nonExpr?.code).not.toContain('import {  }');
    expect(nonExpr?.code).not.toContain('from "lithent/element/scoped"');
  });
});

describe('Vite end-to-end builds for auto-scoped CSS (RQ-7, RQ-8)', () => {
  let root: string;

  const write = (file: string, code: string) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), code);
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'lithent-scoped-css-')));
    write('package.json', '{"type":"module"}');
    write(
      'node_modules/lithent/package.json',
      JSON.stringify({
        name: 'lithent',
        type: 'module',
        exports: {
          '.': './index.js',
          './jsx-runtime': './jsx-runtime.js',
          './jsx-dev-runtime': './jsx-runtime.js',
          './element/scoped': './scoped.js',
        },
      })
    );
    write(
      'node_modules/lithent/index.js',
      'export const h = (tag, props, ...children) => ({ tag, props, children }); export const Fragment = Symbol("F");'
    );
    write(
      'node_modules/lithent/jsx-runtime.js',
      'export const jsx = (tag, props) => ({ tag, props }); export const jsxs = jsx; export const jsxDEV = jsx; export const Fragment = Symbol("F");'
    );
    write(
      'node_modules/lithent/scoped.js',
      'export const createScopeRef = s => ({ __scope: s }); export const mergeScopeRef = (r, s) => ({ r, s }); export const withScopeRef = (p, s) => ({ ...p, s });'
    );
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('builds Light DOM static scoped CSS with 0B JS style runtime, donut scoping, untouched plain CSS, and deduplicated shared scopes', async () => {
    const recorded: ScopedCssMapEntry[] = [];
    write(
      'src/tokens.css',
      ':root { --accent: #0064ff; } .global-btn { color: red; }'
    );
    write('src/shared.scoped.css', '.pill { border-radius: 999px; }');
    write(
      'src/Card.scoped.css',
      '.card { display: grid; } .card > p { color: var(--accent); } .prose :global(h2) { margin: 0; }'
    );
    write(
      'src/Child.tsx',
      `import './shared.scoped.css';
       export const Child = () => <span class="pill">child</span>;`
    );
    write(
      'src/Card.tsx',
      `import './tokens.css';
       import './Card.scoped.css';
       import './shared.scoped.css';
       import { Child } from './Child';
       export const Card = () => (
         <article class="card">
           <p class="pill">body</p>
           <div class="prose" />
           <Child />
         </article>
       );`
    );
    write(
      'src/entry.tsx',
      `import { Card } from './Card'; (globalThis as Record<string, unknown>).__card = Card;`
    );

    const output = (await build({
      root,
      mode: 'production',
      configFile: false,
      logLevel: 'silent',
      plugins: [
        lithentVitePlugin({
          devtoolsInProd: false,
          scopedCss: { onScopeMap: entry => recorded.push({ ...entry }) },
        }),
      ],
      build: {
        write: false,
        cssCodeSplit: true,
        rolldownOptions: { input: join(root, 'src/entry.tsx') },
      },
    })) as Rollup.RollupOutput;

    const jsChunks = output.output.filter(
      (item): item is Rollup.OutputChunk => item.type === 'chunk'
    );
    const cssAssets = output.output.filter(
      (item): item is Rollup.OutputAsset =>
        item.type === 'asset' && item.fileName.endsWith('.css')
    );

    expect(cssAssets.length).toBeGreaterThanOrEqual(1);
    const allCss = cssAssets.map(a => String(a.source)).join('\n');
    const allJs = jsChunks.map(c => c.code).join('\n');

    const cardAttr = computeScopeAttribute(
      join(root, 'src/Card.scoped.css'),
      root
    );
    const sharedAttr = computeScopeAttribute(
      join(root, 'src/shared.scoped.css'),
      root
    );

    // Scoped CSS rewritten with :where([data-l-<hash>])
    expect(allCss).toContain(`.card:where([${cardAttr}])`);
    expect(allCss).toContain(`.prose:where([${cardAttr}]) h2`);
    expect(allCss).toContain(`.pill:where([${sharedAttr}])`);
    // Shared .scoped.css emitted once even though imported by both Card.tsx and Child.tsx.
    expect(allCss.split(`.pill:where([${sharedAttr}])`).length - 1).toBe(1);
    // Plain tokens.css stayed global and untouched.
    expect(allCss).toContain('.global-btn');
    expect(allCss).not.toContain(`.global-btn:where(`);

    // JS tags intrinsic elements with scope attributes; 0B style runtime in Light DOM!
    expect(allJs).toContain(cardAttr);
    expect(allJs).toContain(sharedAttr);
    expect(allJs).not.toContain('createScopeRef');
    expect(allJs).not.toContain('adoptedStyleSheets');
    expect(allJs).not.toContain('CSSStyleSheet');

    // Dev/build scope map recorded both importers for shared.scoped.css.
    const sharedEntry = recorded.findLast(e => e.scopeAttr === sharedAttr);
    expect(sharedEntry?.componentFiles).toHaveLength(2);
  });

  it('produces identical scope attributes in SSR and Client builds (SSR parity)', async () => {
    write('src/Hero.scoped.css', '.hero { padding: 16px; }');
    write(
      'src/Hero.tsx',
      `import './Hero.scoped.css';
       export const Hero = () => <header class="hero">Hello</header>;
       (globalThis as Record<string, unknown>).__hero = Hero;`
    );

    const buildEnv = async (ssr: boolean) =>
      (await build({
        root,
        mode: 'production',
        configFile: false,
        logLevel: 'silent',
        plugins: [lithentVitePlugin({ devtoolsInProd: false })],
        build: {
          write: false,
          ssr,
          rolldownOptions: { input: join(root, 'src/Hero.tsx') },
        },
      })) as Rollup.RollupOutput;

    const clientOut = await buildEnv(false);
    const ssrOut = await buildEnv(true);
    const expectedAttr = computeScopeAttribute(
      join(root, 'src/Hero.scoped.css'),
      root
    );

    const clientJs = clientOut.output
      .filter((o): o is Rollup.OutputChunk => o.type === 'chunk')
      .map(c => c.code)
      .join('\n');
    const ssrJs = ssrOut.output
      .filter((o): o is Rollup.OutputChunk => o.type === 'chunk')
      .map(c => c.code)
      .join('\n');

    expect(clientJs).toContain(expectedAttr);
    expect(ssrJs).toContain(expectedAttr);
  });

  it('emits 0 Light DOM CSS assets and adopts scoped CSS via lithent/element/scoped in shadow: "only" mode', async () => {
    write('src/Widget.scoped.css', '.widget { border: 1px solid; }');
    write(
      'src/Widget.tsx',
      `import './Widget.scoped.css';
       export const Widget = () => <div class="widget">Shadow</div>;
       (globalThis as Record<string, unknown>).__widget = Widget;`
    );

    const output = (await build({
      root,
      mode: 'production',
      configFile: false,
      logLevel: 'silent',
      plugins: [
        lithentVitePlugin({
          devtoolsInProd: false,
          scopedCss: { shadow: 'only' },
        }),
      ],
      build: {
        write: false,
        rolldownOptions: { input: join(root, 'src/Widget.tsx') },
      },
    })) as Rollup.RollupOutput;

    const cssAssets = output.output.filter(
      (item): item is Rollup.OutputAsset =>
        item.type === 'asset' && item.fileName.endsWith('.css')
    );
    const allJs = output.output
      .filter((item): item is Rollup.OutputChunk => item.type === 'chunk')
      .map(c => c.code)
      .join('\n');
    const attr = computeScopeAttribute(
      join(root, 'src/Widget.scoped.css'),
      root
    );

    expect(cssAssets).toHaveLength(0);
    expect(allJs).toContain(`.widget:where([${attr}])`);
    expect(allJs).toContain('__scope');
  });

  it('emits both Light DOM CSS asset and lazy Shadow DOM adoption in hybrid shadow: true mode', async () => {
    write('src/Hybrid.scoped.css', '.hybrid { display: flex; }');
    write(
      'src/Hybrid.tsx',
      `import './Hybrid.scoped.css';
       export const Hybrid = () => <section class="hybrid">Both</section>;
       (globalThis as Record<string, unknown>).__hybrid = Hybrid;`
    );

    const output = (await build({
      root,
      mode: 'production',
      configFile: false,
      logLevel: 'silent',
      plugins: [
        lithentVitePlugin({
          devtoolsInProd: false,
          scopedCss: { shadow: true },
        }),
      ],
      build: {
        write: false,
        rolldownOptions: { input: join(root, 'src/Hybrid.tsx') },
      },
    })) as Rollup.RollupOutput;

    const cssAssets = output.output.filter(
      (item): item is Rollup.OutputAsset =>
        item.type === 'asset' && item.fileName.endsWith('.css')
    );
    const allCss = cssAssets.map(a => String(a.source)).join('\n');
    const allJs = output.output
      .filter((item): item is Rollup.OutputChunk => item.type === 'chunk')
      .map(c => c.code)
      .join('\n');
    const attr = computeScopeAttribute(
      join(root, 'src/Hybrid.scoped.css'),
      root
    );

    // Light DOM static CSS asset is emitted.
    expect(cssAssets.length).toBeGreaterThanOrEqual(1);
    expect(allCss).toContain(`.hybrid:where([${attr}])`);
    // Shadow DOM inline sheet + helper ref is also bundled.
    expect(allJs).toContain(`.hybrid:where([${attr}])`);
    expect(allJs).toContain('__scope');
  });

  it('keeps explicit ?inline value imports intact in shadow: "only" mode while still scoping CSS', async () => {
    write('src/Manual.scoped.css', '.manual { opacity: 0.9; }');
    write(
      'src/Manual.tsx',
      `import manualCss from './Manual.scoped.css?inline';
       export const Manual = () => <div class="manual">{manualCss}</div>;
       (globalThis as Record<string, unknown>).__manual = { Manual, manualCss };`
    );

    const output = (await build({
      root,
      mode: 'production',
      configFile: false,
      logLevel: 'silent',
      plugins: [
        lithentVitePlugin({
          devtoolsInProd: false,
          scopedCss: { shadow: 'only' },
        }),
      ],
      build: {
        write: false,
        rolldownOptions: { input: join(root, 'src/Manual.tsx') },
      },
    })) as Rollup.RollupOutput;

    const allJs = output.output
      .filter((item): item is Rollup.OutputChunk => item.type === 'chunk')
      .map(c => c.code)
      .join('\n');
    const attr = computeScopeAttribute(
      join(root, 'src/Manual.scoped.css'),
      root
    );

    // CSS was scoped by cssPlugin, value import was not clobbered, and JSX was not auto-scoped.
    expect(allJs).toContain(`.manual:where([${attr}])`);
    expect(allJs).not.toContain('__scope');
  });
});
