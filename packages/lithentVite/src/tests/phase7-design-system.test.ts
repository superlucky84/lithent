import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { build, createServer, type Rollup } from 'vite';
import { lithentVitePlugin } from '../plugin';
import { computeScopeAttribute, SCOPED_CSS_MAP_ENDPOINT } from '../scopedCss';
import { extractDesignSystemManifest } from '../designSystem';
import {
  analyzeComponentStaticClasses,
  checkPlainCssGlobalLeak,
  checkScopedCssBareGlobal,
  checkTokenBypassInCss,
  checkUnknownStaticClasses,
  checkUnusedScopedClasses,
  extractScopedCssClasses,
  type CssGuardrailDiagnostic,
} from '../cssGuardrails';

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

describe('Phase 7 — Layer 2 primitives, Design System Manifest, ax-dx CSS guardrails & dev scope map', () => {
  let root: string;

  const write = (file: string, code: string) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), code);
  };

  beforeEach(() => {
    root = realpathSync(mkdtempSync(join(tmpdir(), 'lithent-phase7-')));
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
          './devHelper': './devHelper.js',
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
      'node_modules/lithent/devHelper.js',
      'export const createHmrBoundary = c => c;'
    );
    write(
      'node_modules/lithent/scoped.js',
      'export const createScopeRef = s => ({ __scope: s }); export const mergeScopeRef = (r, s) => ({ r, s }); export const withScopeRef = (p, s) => ({ ...p, s });'
    );
  });

  afterEach(() => rmSync(root, { recursive: true, force: true }));

  it('builds Layer 2 <Stack>/<Row>/<Grid> + Layout.scoped.css in Light DOM (0B runtime, 0 warnings) and Shadow DOM (auto-adopted)', async () => {
    write('src/tokens.css', SHARED_TOKENS_CSS);
    write('src/ui/Layout.tsx', SHARED_LAYOUT_TSX);
    write('src/ui/Layout.scoped.css', SHARED_LAYOUT_CSS);
    write('src/ui/index.ts', SHARED_UI_INDEX);
    write(
      'src/entry.tsx',
      `import './tokens.css';
       import { Stack, Row, Grid } from './ui';
       export const Page = () => (
         <Stack gap="4">
           <Row gap="2" justify="between"><span>A</span><span>B</span></Row>
           <Grid cols="2" gap="3"><div>1</div><div>2</div></Grid>
         </Stack>
       );
       (globalThis as Record<string, unknown>).__page = Page;`
    );

    const lightDiags: CssGuardrailDiagnostic[] = [];
    const lightOut = (await build({
      root,
      mode: 'production',
      configFile: false,
      logLevel: 'silent',
      plugins: [
        lithentVitePlugin({
          devtoolsInProd: false,
          scopedCss: {
            guardrails: { onDiagnostic: d => lightDiags.push(d) },
          },
        }),
      ],
      build: {
        write: false,
        rolldownOptions: { input: join(root, 'src/entry.tsx') },
      },
    })) as Rollup.RollupOutput;

    const layoutAttr = computeScopeAttribute(
      join(root, 'src/ui/Layout.scoped.css'),
      root
    );
    const lightCss = lightOut.output
      .filter(
        (o): o is Rollup.OutputAsset =>
          o.type === 'asset' && o.fileName.endsWith('.css')
      )
      .map(a => String(a.source))
      .join('\n');
    const lightJs = lightOut.output
      .filter((o): o is Rollup.OutputChunk => o.type === 'chunk')
      .map(c => c.code)
      .join('\n');

    // Zero guardrail warnings on canonical Layer 1 + Layer 2 files.
    expect(lightDiags).toEqual([]);
    // Layer 2 selectors are scoped with zero specificity bump; tokens remain global.
    expect(lightCss).toContain(`.stack:where([${layoutAttr}])`);
    expect(lightCss).toContain(`.row:where([${layoutAttr}])`);
    expect(lightCss).toContain(`.grid:where([${layoutAttr}])`);
    expect(lightCss).toContain('--space-4');
    // Light DOM prod build has 0B JS style runtime & 0B dev reverse scope map!
    expect(lightJs).toContain(layoutAttr);
    expect(lightJs).not.toContain('createScopeRef');
    expect(lightJs).not.toContain('__LITHENT_SCOPED_CSS_MAP__');
    expect(lightJs).not.toContain(SCOPED_CSS_MAP_ENDPOINT);

    // Shadow DOM mode: Layout primitives auto-adopt Layout.scoped.css into ShadowRoot.
    write(
      'src/shadow-entry.tsx',
      `import { Stack, Row, Grid } from './ui';
       (globalThis as Record<string, unknown>).__layout = { Stack, Row, Grid };`
    );
    const shadowOut = (await build({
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
        rolldownOptions: { input: join(root, 'src/shadow-entry.tsx') },
      },
    })) as Rollup.RollupOutput;

    const shadowCssAssets = shadowOut.output.filter(
      (o): o is Rollup.OutputAsset =>
        o.type === 'asset' && o.fileName.endsWith('.css')
    );
    const shadowJs = shadowOut.output
      .filter((o): o is Rollup.OutputChunk => o.type === 'chunk')
      .map(c => c.code)
      .join('\n');

    expect(shadowCssAssets).toHaveLength(0);
    expect(shadowJs).toContain(`.stack:where([${layoutAttr}])`);
    expect(shadowJs).toContain('__scope');
  });

  it('extracts compact Design System Manifest for tokens.css and Layer 2 ui/ components (and returns null when absent)', () => {
    // Empty project without tokens.css or ui/ returns null (zero noise).
    expect(extractDesignSystemManifest(root)).toBeNull();

    write('src/tokens.css', SHARED_TOKENS_CSS);
    write('src/ui/Layout.tsx', SHARED_LAYOUT_TSX);
    write('src/ui/Layout.scoped.css', SHARED_LAYOUT_CSS);
    write('src/ui/index.ts', SHARED_UI_INDEX);

    const manifest = extractDesignSystemManifest(root);
    expect(manifest).not.toBeNull();
    expect(manifest!.tokens?.file).toBe('src/tokens.css');
    expect(manifest!.tokens?.variables['--color-accent']).toBe('#2563eb');
    expect(manifest!.tokens?.variables['--space-4']).toBe('1rem');
    expect(manifest!.tokens?.categories.color).toContain('--color-accent');
    expect(manifest!.tokens?.categories.space).toContain('--space-4');

    const byName = new Map(manifest!.components.map(c => [c.name, c]));
    expect([...byName.keys()].sort()).toEqual(['Grid', 'Row', 'Stack']);
    expect(byName.get('Stack')?.scopedCss).toBe('src/ui/Layout.scoped.css');
    expect(byName.get('Stack')?.props.gap).toEqual({
      type: 'SpaceToken',
      required: false,
      variants: ['0', '1', '2', '3', '4', '5', '6', '8'],
    });
    expect(byName.get('Grid')?.props.cols?.variants).toEqual([
      '1',
      '2',
      '3',
      '4',
      'auto',
    ]);
    expect(byName.get('Row')?.props.wrap).toEqual({
      type: 'boolean',
      required: false,
    });
  });

  it('enforces ax-dx CSS guardrails accurately with zero false positives (DC-11, DC-13, #188 RQ-8)', async () => {
    // 1. Unit checks for bare :global(...) vs anchored :global(...)
    const bareHits = checkScopedCssBareGlobal(
      `
      .prose :global(h2) { margin: 0; }
      :global([data-density="compact"]) .card { padding: 4px; }
      .card:global(.open) { opacity: 1; }
      :global(.leaked-global) { color: red; }
      /* lithent-css-ignore */
      :global(.ignored-leak) { color: blue; }
      `,
      'src/Card.scoped.css',
      'warn'
    );
    expect(bareHits).toHaveLength(1);
    expect(bareHits[0].code).toBe('bare-global-selector');
    expect(bareHits[0].detail).toContain(':global(.leaked-global)');

    // 2. Unit checks for hardcoded color token bypass & ignore escape hatch
    const tokenHits = checkTokenBypassInCss(
      `
      .ok {
        --local-tint: #123456;
        color: var(--color-text);
        background: var(--color-surface, #ffffff);
        border-color: transparent;
      }
      .bad {
        color: #ff0000;
        background: rgb(10, 20, 30); /* lithent-css-ignore */
      }
      .inline-bad { border-color: oklch(0.6 0.2 250); }
      `,
      'src/Card.scoped.css',
      'warn'
    );
    expect(tokenHits.map(d => d.detail)).toEqual(['#ff0000', 'oklch(']);

    // 3. Unit checks for plain CSS global leak vs allowlisted tokens.css / reset.css
    expect(
      checkPlainCssGlobalLeak('.btn { color: red; }', 'src/tokens.css', 'warn')
    ).toEqual([]);
    expect(
      checkPlainCssGlobalLeak('body { margin: 0; }', 'src/reset.css', 'warn')
    ).toEqual([]);
    expect(
      checkPlainCssGlobalLeak(
        '/* lithent-css-ignore-file */\n.btn { color: red; }',
        'src/legacy.css',
        'warn'
      )
    ).toEqual([]);
    expect(
      checkPlainCssGlobalLeak('.btn { color: red; }', 'src/Card.css', 'warn')
    ).toHaveLength(1);

    // 4. Unit checks for static class mismatch vs dynamic class zero false positives
    const declared = extractScopedCssClasses(
      '.card { padding: 8px; } .unused { margin: 0; } .prose :global(.ext) { color: inherit; }'
    );
    const staticAnalysis = analyzeComponentStaticClasses(`
      import './Card.scoped.css';
      export const Card = () => <div class="card typo-cls">hi</div>;
    `);
    expect(
      checkUnknownStaticClasses(
        staticAnalysis,
        declared,
        'src/Card.tsx',
        'warn'
      )
    ).toHaveLength(1);
    expect(
      checkUnusedScopedClasses(
        'src/Card.scoped.css',
        declared,
        [staticAnalysis],
        'warn'
      ).map(d => d.detail)
    ).toEqual(['unused', 'prose']);

    // Dynamic class expression skips mismatch/unused checks completely (0 false positives).
    const dynamicAnalysis = analyzeComponentStaticClasses(`
      import './Card.scoped.css';
      export const Card = ({ active }: { active: boolean }) => (
        <div class={active ? 'card' : 'other'}>hi</div>
      );
    `);
    expect(dynamicAnalysis.hasDynamicClass).toBe(true);
    expect(
      checkUnknownStaticClasses(
        dynamicAnalysis,
        declared,
        'src/Card.tsx',
        'warn'
      )
    ).toEqual([]);
    expect(
      checkUnusedScopedClasses(
        'src/Card.scoped.css',
        declared,
        [dynamicAnalysis],
        'warn'
      )
    ).toEqual([]);

    // 5. Integration: App WITHOUT tokens.css (1.x app) gets 0 token/plain-CSS warnings!
    write('src/App.css', '.legacy-global { color: #112233; }');
    write('src/Box.scoped.css', '.box { color: #ff0000; }');
    write(
      'src/app1x.tsx',
      `import './App.css';
       import './Box.scoped.css';
       export const App = () => <div class="box legacy-global">1.x</div>;
       (globalThis as Record<string, unknown>).__app1x = App;`
    );
    const diags1x: CssGuardrailDiagnostic[] = [];
    await build({
      root,
      mode: 'production',
      configFile: false,
      logLevel: 'silent',
      plugins: [
        lithentVitePlugin({
          devtoolsInProd: false,
          scopedCss: {
            guardrails: { onDiagnostic: d => diags1x.push(d) },
          },
        }),
      ],
      build: {
        write: false,
        rolldownOptions: { input: join(root, 'src/app1x.tsx') },
      },
    });
    expect(diags1x).toEqual([]);

    // 6. Integration: App WITH tokens.css warns by default (DC-13) and fails build on tokens: 'error'.
    write('src/tokens.css', SHARED_TOKENS_CSS);
    write(
      'src/Bad.scoped.css',
      '.card { color: #e11d48; }\n.orphan { padding: 4px; }\n:global(.bare) { margin: 0; }'
    );
    write(
      'src/Bad.tsx',
      `import './tokens.css';
       import './Bad.scoped.css';
       export const Bad = () => <div class="card missing">bad</div>;
       (globalThis as Record<string, unknown>).__bad = Bad;`
    );
    const diags3Layer: CssGuardrailDiagnostic[] = [];
    await build({
      root,
      mode: 'production',
      configFile: false,
      logLevel: 'silent',
      plugins: [
        lithentVitePlugin({
          devtoolsInProd: false,
          scopedCss: {
            guardrails: { onDiagnostic: d => diags3Layer.push(d) },
          },
        }),
      ],
      build: {
        write: false,
        rolldownOptions: { input: join(root, 'src/Bad.tsx') },
      },
    });
    expect(diags3Layer.map(d => d.code).sort()).toEqual([
      'bare-global-selector',
      'hardcoded-color',
      'unknown-scoped-class',
      'unused-scoped-class',
    ]);

    // Opt-in `tokens: 'error'` blocks the production build.
    await expect(
      build({
        root,
        mode: 'production',
        configFile: false,
        logLevel: 'silent',
        plugins: [
          lithentVitePlugin({
            devtoolsInProd: false,
            scopedCss: {
              guardrails: { tokens: 'error' },
            },
          }),
        ],
        build: {
          write: false,
          rolldownOptions: { input: join(root, 'src/Bad.tsx') },
        },
      })
    ).rejects.toThrow(/Hardcoded color "#e11d48"/);
  });

  it('serves dev-only reverse scope map over HTTP and exposes lithent_get_design_system in Dev MCP', async () => {
    write('src/tokens.css', SHARED_TOKENS_CSS);
    write('src/ui/Layout.tsx', SHARED_LAYOUT_TSX);
    write('src/ui/Layout.scoped.css', SHARED_LAYOUT_CSS);
    write('src/Orders.scoped.css', '.orders { color: #ff00aa; }');
    write(
      'src/Orders.tsx',
      `import './Orders.scoped.css';
       export const Orders = () => <section class="orders">Orders</section>;`
    );

    const server = await createServer({
      root,
      configFile: false,
      logLevel: 'silent',
      server: { host: '127.0.0.1', port: 0 },
      plugins: [lithentVitePlugin({ agentMcp: true })],
    });
    try {
      await server.listen();
      const { port } = server.httpServer!.address() as AddressInfo;
      const baseUrl = `http://127.0.0.1:${port}`;

      // Trigger transform of Orders.tsx & Orders.scoped.css in dev server.
      await server.transformRequest('/src/Orders.tsx');
      await server.transformRequest('/src/Orders.scoped.css');

      const expectedAttr = computeScopeAttribute(
        join(root, 'src/Orders.scoped.css'),
        root
      );

      // 1. Dev HTTP reverse scope map endpoint
      const mapRes = await fetch(`${baseUrl}${SCOPED_CSS_MAP_ENDPOINT}`);
      expect(mapRes.status).toBe(200);
      const mapJson = (await mapRes.json()) as {
        scopes: Record<
          string,
          { scopeAttr: string; cssFile: string; componentFiles: string[] }
        >;
        diagnostics: CssGuardrailDiagnostic[];
      };
      expect(mapJson.scopes[expectedAttr]).toEqual({
        scopeAttr: expectedAttr,
        cssFile: 'src/Orders.scoped.css',
        componentFiles: ['src/Orders.tsx'],
      });
      expect(mapJson.diagnostics.some(d => d.code === 'hardcoded-color')).toBe(
        true
      );

      // 2. Dev MCP `tools/list` exposes `lithent_get_design_system` (and keeps 0 layout/scroll probe tools).
      const rpc = async (method: string, params?: object) => {
        const res = await fetch(`${baseUrl}/__lithent_mcp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        });
        return (await res.json()) as {
          result: {
            tools?: Array<{ name: string }>;
            structuredContent?: Record<string, unknown>;
          };
        };
      };

      const listRes = await rpc('tools/list');
      const toolNames = (listRes.result.tools ?? []).map(t => t.name);
      expect(toolNames).toContain('lithent_get_design_system');
      expect(toolNames.some(n => n.includes('layout'))).toBe(false);
      expect(toolNames.some(n => n.includes('scroll'))).toBe(false);

      // 3. Full manifest + reverse map + diagnostics via MCP
      const dsRes = await rpc('tools/call', {
        name: 'lithent_get_design_system',
        arguments: {},
      });
      const ds = dsRes.result.structuredContent as {
        tokens?: { file: string; variables: Record<string, string> };
        components: Array<{ name: string; file: string; scopedCss?: string }>;
        scopeMap: Record<string, { cssFile: string; componentFiles: string[] }>;
        diagnostics: CssGuardrailDiagnostic[];
      };
      expect(ds.tokens?.file).toBe('src/tokens.css');
      expect(ds.components.map(c => c.name).sort()).toEqual([
        'Grid',
        'Row',
        'Stack',
      ]);
      expect(ds.scopeMap[expectedAttr]?.cssFile).toBe('src/Orders.scoped.css');
      expect(ds.diagnostics.some(d => d.code === 'hardcoded-color')).toBe(true);

      // 4. Single-attribute reverse lookup via MCP `scopeAttr` argument
      const lookupRes = await rpc('tools/call', {
        name: 'lithent_get_design_system',
        arguments: { scopeAttr: expectedAttr },
      });
      expect(lookupRes.result.structuredContent).toEqual({
        scopeAttr: expectedAttr,
        match: {
          scopeAttr: expectedAttr,
          cssFile: 'src/Orders.scoped.css',
          componentFiles: ['src/Orders.tsx'],
        },
      });

      // W-5: prototype keys like `toString` must return `match: null`.
      const protoRes = await rpc('tools/call', {
        name: 'lithent_get_design_system',
        arguments: { scopeAttr: 'toString' },
      });
      expect(protoRes.result.structuredContent).toEqual({
        scopeAttr: 'toString',
        match: null,
      });

      // W-2: dev scope map endpoint rejects non-GET methods (405) and non-loopback Origins (403).
      const postRes = await fetch(`${baseUrl}${SCOPED_CSS_MAP_ENDPOINT}`, {
        method: 'POST',
      });
      expect(postRes.status).toBe(405);
      const evilOriginRes = await fetch(
        `${baseUrl}${SCOPED_CSS_MAP_ENDPOINT}`,
        {
          headers: { Origin: 'https://evil.example' },
        }
      );
      expect(evilOriginRes.status).toBe(403);

      // C-2: fixing a violation during dev clears stale diagnostics immediately on re-transform.
      write('src/Orders.scoped.css', '.orders { color: var(--color-accent); }');
      server.moduleGraph.invalidateAll();
      await server.transformRequest('/src/Orders.scoped.css');

      const mapAfterFix = (await (
        await fetch(`${baseUrl}${SCOPED_CSS_MAP_ENDPOINT}`)
      ).json()) as { diagnostics: CssGuardrailDiagnostic[] };
      expect(mapAfterFix.diagnostics).toEqual([]);

      const dsAfterFix = (
        await rpc('tools/call', {
          name: 'lithent_get_design_system',
          arguments: {},
        })
      ).result.structuredContent as { diagnostics: CssGuardrailDiagnostic[] };
      expect(dsAfterFix.diagnostics).toEqual([]);
    } finally {
      await server.close();
    }
  });

  it('prevents false positives on :is/:not/:has, strings/URLs/relative colors, CSS nesting, CSS Modules, ?inline, root global.css, and destructured fTags (C-3, W-1)', async () => {
    // 1. Recursive class extraction inside :is(), :where(), :not(), :has()
    const classes = extractScopedCssClasses(`
      .card { padding: var(--space-4); }
      .card:not(.compact) { padding: var(--space-6); }
      :is(.header, .footer) { display: flex; }
      .box:has(> .thumb) { gap: var(--space-2); }
    `);
    expect([...classes].sort()).toEqual([
      'box',
      'card',
      'compact',
      'footer',
      'header',
      'thumb',
    ]);

    // 2. Strings, url(#id), data URIs with semicolons, and relative/channel token colors do not false-positive.
    const tokenClean = checkTokenBypassInCss(
      `
      .icon::before { content: "Issue #123"; }
      .svg { filter: url(#abc); background-image: url("sprite.svg#bad"); }
      .data { background-image: url("data:image/svg+xml;utf8,<svg fill='#ff0000'/>"); }
      .rel { color: oklch(from var(--color-accent) l c h / 0.5); }
      .chan { background: rgb(var(--accent-rgb) / 0.15); }
      `,
      'src/Safe.scoped.css',
      'error'
    );
    expect(tokenClean).toEqual([]);

    // 3. CSS Nesting inside local rule is anchored (0 false positives), while comma-listed bare :global is caught even with an unrelated ignore elsewhere.
    const nestedGlobal = checkScopedCssBareGlobal(
      `.prose { :global(h2) { margin: 0; } }`,
      'src/Prose.scoped.css',
      'warn'
    );
    expect(nestedGlobal).toEqual([]);

    const commaBare = checkScopedCssBareGlobal(
      `
      .ok { color: #ff0000; /* lithent-css-ignore */ }
      .card, :global(.leaked) { margin: 0; }
      `,
      'src/Comma.scoped.css',
      'warn'
    );
    expect(commaBare).toHaveLength(1);
    expect(commaBare[0].detail).toBe(':global(.leaked)');

    // 4. *.module.css is skipped by plain CSS leak check.
    expect(
      checkPlainCssGlobalLeak(
        '.btn { color: red; }',
        'src/Btn.module.css',
        'warn'
      )
    ).toEqual([]);

    // 5. Ignored class line still counts `.card` as used; destructured & dynamic fTags skip mismatch checks.
    const ignoredLine = analyzeComponentStaticClasses(`
      import './Card.scoped.css';
      export const Card = () => (
        /* lithent-css-ignore */
        <div class="card ext">hi</div>
      );
    `);
    expect(
      checkUnknownStaticClasses(
        ignoredLine,
        new Set(['card']),
        'src/Card.tsx',
        'warn'
      )
    ).toEqual([]);
    expect(
      checkUnusedScopedClasses(
        'src/Card.scoped.css',
        new Set(['card']),
        [ignoredLine],
        'warn'
      )
    ).toEqual([]);

    const destructuredFTags = analyzeComponentStaticClasses(`
      import './Card.scoped.css';
      import { fTags } from 'lithent/ftags';
      const { div } = fTags;
      export const Card = () => div({ class: 'card' }, 'hi');
    `);
    expect(destructuredFTags.hasDynamicClass).toBe(true);

    const dynamicFTagsProps = analyzeComponentStaticClasses(`
      import './Card.scoped.css';
      import { fTags } from 'lithent/ftags';
      export const Card = (p: Record<string, unknown>) => fTags.div(p, 'hi');
    `);
    expect(dynamicFTagsProps.hasDynamicClass).toBe(true);

    // 6. Real Vite build with tokens.css + root global.css + ?inline plain CSS + CSS module -> 0 false warnings.
    write('src/tokens.css', SHARED_TOKENS_CSS);
    write('src/global.css', '.sr-only { position: absolute; }');
    write('src/raw-plain.css', '.raw { display: block; }');
    write('src/Mod.module.css', '.mod { display: grid; }');
    write('src/Item.scoped.css', '.item { color: var(--color-text); }');
    write(
      'src/Item.tsx',
      `import './tokens.css';
       import './global.css';
       import rawCss from './raw-plain.css?inline';
       import styles from './Mod.module.css';
       import './Item.scoped.css';
       export const Item = () => <div class="item sr-only">{rawCss}{styles.mod}</div>;
       (globalThis as Record<string, unknown>).__item = Item;`
    );
    const diags: CssGuardrailDiagnostic[] = [];
    await build({
      root,
      mode: 'production',
      configFile: false,
      logLevel: 'silent',
      plugins: [
        lithentVitePlugin({
          devtoolsInProd: false,
          scopedCss: {
            guardrails: { onDiagnostic: d => diags.push(d) },
          },
        }),
      ],
      build: {
        write: false,
        rolldownOptions: { input: join(root, 'src/Item.tsx') },
      },
    });
    expect(diags).toEqual([]);
  });

  it('hardens Design System extraction against cyclic aliases, uppercase constants, dark-mode token overrides, missing semicolons, extends, and default exports (W-3, S-3)', () => {
    write(
      'src/tokens.css',
      `:root {
         --color-bg: #ffffff;
         --space-last: 2rem
       }
       @media (prefers-color-scheme: dark) {
         :root { --color-bg: #0f172a; }
       }`
    );
    write(
      'src/ui/Badge/index.tsx',
      `import '@/ui/Badge.scoped.css';
       type CycleA = CycleB;
       type CycleB = CycleA;
       interface BaseProps { id?: string; }
       export interface BadgeProps extends BaseProps { tone?: 'info' | 'warn'; }
       export const DEFAULT_TONE = 'info';
       export const BADGE_SIZES = ['sm', 'md'] as const;
       export const Cyclic = (_p: CycleA) => <span />;
       export default function Badge(_p: BadgeProps) { return <span />; }`
    );

    const manifest = extractDesignSystemManifest(root);
    expect(manifest).not.toBeNull();
    // Base :root value preserved over @media dark override; trailing-semicolon-omitted token parsed.
    expect(manifest!.tokens?.variables['--color-bg']).toBe('#ffffff');
    expect(manifest!.tokens?.variables['--space-last']).toBe('2rem');

    const names = manifest!.components.map(c => c.name).sort();
    expect(names).toEqual(['Badge', 'Cyclic']);
    expect(names).not.toContain('DEFAULT_TONE');
    expect(names).not.toContain('BADGE_SIZES');

    const badge = manifest!.components.find(c => c.name === 'Badge')!;
    expect(badge.scopedCss).toBe('@/ui/Badge.scoped.css');
    expect(badge.props.id).toEqual({ type: 'string', required: false });
    expect(badge.props.tone?.variants).toEqual(['info', 'warn']);
  });

  it('guarantees 0B style JS runtime and 0B dev reverse-map in Light DOM production builds (Phase 9)', async () => {
    write(
      'node_modules/lithent/scoped.js',
      `const MARKER = '__SHOULD_NEVER_BE_IN_LIGHT_DOM_PROD__';
       export const createScopeRef = () => MARKER;
       export const mergeScopeRef = () => MARKER;
       export const withScopeRef = () => MARKER;`
    );
    write(
      'src/tokens.css',
      `@layer tokens { :root { --color-accent: #2563eb; --space-4: 1rem; } }`
    );
    write(
      'src/Card.scoped.css',
      `.card { padding: var(--space-4); color: var(--color-accent); }`
    );
    write(
      'src/main.tsx',
      `import './tokens.css';
       import './Card.scoped.css';
       export const Card = () => <article class="card">Hello</article>;`
    );

    const out = await build({
      root,
      mode: 'production',
      configFile: false,
      logLevel: 'silent',
      plugins: [lithentVitePlugin({ devtoolsInProd: false })],
      build: {
        write: false,
        minify: false,
        lib: {
          entry: join(root, 'src/main.tsx'),
          formats: ['es'],
          fileName: 'main',
        },
      },
    });

    const outputs = (Array.isArray(out) ? out : [out]).flatMap(r =>
      'output' in r ? r.output : []
    );
    const jsBundle = outputs
      .flatMap(o => (o.type === 'chunk' ? [o.code] : []))
      .join('\n');
    const cssBundle = outputs
      .flatMap(o =>
        o.type === 'asset' && o.fileName.endsWith('.css')
          ? [String(o.source)]
          : []
      )
      .join('\n');

    expect(cssBundle).toContain(':where([data-l-');
    expect(jsBundle).toContain('data-l-');
    expect(jsBundle).not.toContain('__SHOULD_NEVER_BE_IN_LIGHT_DOM_PROD__');
    expect(jsBundle).not.toContain('createScopeRef');
    expect(jsBundle).not.toContain('mergeScopeRef');
    expect(jsBundle).not.toContain('withScopeRef');
    expect(jsBundle).not.toContain('__LITHENT_SCOPED_CSS_MAP__');
    expect(jsBundle).not.toContain('/@lithent-scoped-css/');
  });
});
