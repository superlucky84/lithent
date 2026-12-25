/**
 * RC-4 size gate.
 *
 * The base core is held to 4,900B: the 4,800B reference of docs/bundle-size
 * plus the render error recovery of docs/render-error-recovery (DC-4, 4,880B
 * when set). The allowances once added for layout, render paths and cleanup
 * recovery (24B + 101B + 28B, a 4,953B budget) were won back by the size work
 * in docs/bundle-size.
 * The concurrent budget is staged and rises per phase
 * (REQUIREMENTS §8) — raise `CONCURRENT_BUDGET` only when entering the phase
 * that is allowed to spend it.
 *
 * @lithent/router is measured the way an app ships it (docs/router DESIGN
 * DC-15): the typical set of exports bundled and minified with esbuild,
 * lithent left external.
 *
 *   node scripts/size-report.js            report + enforce
 *   node scripts/size-report.js --report   report only, never fails
 */
import { buildSync, transformSync } from 'esbuild';
import { readFileSync } from 'fs';
import { brotliCompressSync, gzipSync } from 'zlib';

/** Budgets in brotli bytes. Baseline at f3921cc: base = 4,734. */
const BASE_BUDGET = 4900; // docs/render-error-recovery DC-4; 4,880B when set.
const CONCURRENT_PHASE = 'T2 (fiber work loop)';
const CONCURRENT_BUDGET = 9000; // Phase 0 4800, T1 5400, T1.5 6200; T2 (D15)
/** lithent/element RC-3 (docs/element/REQUIREMENTS.md §4). */
const ELEMENT_BUDGET = 1000;
/**
 * lithent/agent RQ-10 (docs/agent-ui/DESIGN.md DC-9, DC-16): 2,000B raised
 * to 2,500B, with room for the Phase 7 hardening. connectWebMCP shares the
 * entry; bundlers drop it when unused.
 */
const AGENT_BUDGET = 2500;
/**
 * lithent/live RQ-10 (docs/agent-ui/DESIGN.md DC-9, DC-17): the host
 * controller, 3,000B raised to 5,500B with room for the Phase 7 hardening
 * (direct mode and <lithent-live> share the entry; ESM consumers split or
 * drop them). The sandbox runtime bundles the core, helpers, templates and
 * lithent/agent for the iframe.
 */
const LIVE_BUDGET = 5500;
const LIVE_RUNTIME_BUDGET = 11000;
/** @lithent/router DC-15 (6,000B) → DC-28 (8,500B) → DC-40 (9,500B after #162–#163: 9,158B measured). */
const ROUTER_BUDGET = 9500;
/** @lithent/router/agent (docs/agent-router DC-6: 2,500B → 3,500B; standalone adapter, router/lithent external). */
const ROUTER_AGENT_BUDGET = 3500;
/** The typical set with @lithent/router/recorder (docs/ax-recorder DC-2). */
const ROUTER_RECORDER_BUDGET = 11700;
const ROUTER_TYPICAL = [
  'createBrowserRouter',
  'RouterProvider',
  'Outlet',
  'Link',
  'NavLink',
  'useParams',
  'useNavigation',
  'useRouteLoaderData',
  'redirect',
  'data',
  'isRouteErrorResponse',
  'ScrollRestoration',
];

/**
 * The router's typical app set, bundled and minified like an app would. In two
 * steps: in one, the names that the build gave to the imports of its chunks
 * change the short names and with them the size, by 30B for the same code.
 */
const routerTypical = (file, extra = '') => {
  readFileSync(file); // not built: reported below
  const { outputFiles } = buildSync({
    stdin: {
      contents: `export { ${ROUTER_TYPICAL.join(', ')} } from './${file}';${extra}`,
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: 'esm',
    external: ['lithent', 'lithent/*'],
    // As in a production build: without it the development code counts too.
    define: { 'process.env.NODE_ENV': '"production"' },
    write: false,
    logLevel: 'error',
  });
  const { code } = transformSync(outputFiles[0].text, {
    minify: true,
    format: 'esm',
  });
  return Buffer.from(code);
};

/** The same set in an app that records with `@lithent/router/recorder`. */
const routerRecorder = file =>
  routerTypical(
    'packages/router/dist/lithentRouter.mjs',
    `export { createLithentRecorder } from './${file}';`
  );

/** Standalone `@lithent/router/agent` entry minified (router chunk & lithent external). */
const routerAgent = file => {
  const src = readFileSync(file, 'utf8');
  const { code } = transformSync(src, { minify: true, loader: 'js' });
  return Buffer.from(code);
};

const targets = [
  {
    label: `lithent (base; ${BASE_BUDGET}B reference)`,
    file: 'dist/lithent.umd.js',
    budget: BASE_BUDGET,
  },
  {
    label: `lithent-concurrent — ${CONCURRENT_PHASE}`,
    file: 'lithentConcurrent/dist/lithentConcurrent.umd.js',
    budget: CONCURRENT_BUDGET,
  },
  {
    label: 'lithent/element',
    file: 'element/dist/lithentElement.umd.js',
    budget: ELEMENT_BUDGET,
  },
  {
    label: 'lithent/agent',
    file: 'agent/dist/lithentAgent.umd.js',
    budget: AGENT_BUDGET,
  },
  {
    label: 'lithent/live',
    file: 'live/dist/lithentLive.umd.js',
    budget: LIVE_BUDGET,
  },
  {
    label: 'lithent/live/runtime (sandbox)',
    file: 'live/dist/sandboxRuntime.umd.js',
    budget: LIVE_RUNTIME_BUDGET,
  },
  {
    label:
      '@lithent/router (typical app set, esbuild minify, lithent external)',
    file: 'packages/router/dist/lithentRouter.mjs',
    budget: ROUTER_BUDGET,
    read: routerTypical,
  },
  {
    label: '@lithent/router/agent (esbuild minify, router/lithent external)',
    file: 'packages/router/dist/agent.mjs',
    budget: ROUTER_AGENT_BUDGET,
    read: routerAgent,
  },
  {
    label: '@lithent/router typical set + recorder (lithent external)',
    file: 'packages/router/dist/recorder.mjs',
    budget: ROUTER_RECORDER_BUDGET,
    read: routerRecorder,
  },
];

const reportOnly = process.argv.includes('--report');
let failed = false;

for (const { label, file, budget, read = readFileSync } of targets) {
  let bytes;
  try {
    bytes = read(file);
  } catch {
    console.log(`${label}\n  ${file} — not built`);
    failed = true;
    continue;
  }

  const br = brotliCompressSync(bytes).length;
  const over = br > budget;
  failed ||= over;

  console.log(
    `${label}\n  ${file}\n  raw ${bytes.length}  gzip ${gzipSync(bytes, { level: 9 }).length}  ` +
      `br ${br} / ${budget} ${over ? `OVER by ${br - budget}` : `(${budget - br} B headroom)`}`
  );
}

if (failed && !reportOnly) {
  console.error('\nRC-4: required build missing or brotli budget exceeded.');
  process.exit(1);
}
