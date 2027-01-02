import { buildSync } from 'esbuild';
import { execFileSync } from 'node:child_process';
import {
  mkdtemp,
  mkdir,
  readFile,
  readdir,
  writeFile,
  access,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { releasePackages } from './release-packages.mjs';
import {
  fileIdentity,
  readJson,
  sourceIdentity,
  validatePackedPackage,
} from './artifact-utils.mjs';

const repo = fileURLToPath(new URL('../', import.meta.url));
const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--output-dir'))
  throw new Error(
    'Usage: node scripts/verify-release.mjs [--output-dir directory]'
  );
const work = await mkdtemp(join(tmpdir(), 'lithent-release-'));
const packs = args.length ? resolve(repo, args[1]) : join(work, 'packs');
await mkdir(packs, { recursive: true });
if ((await readdir(packs)).length)
  throw new Error('Release output directory must be empty');
// The root build deliberately excludes the generator. Require its build to
// pass too, rather than packing stale output left by a failed tsc invocation.
execFileSync('pnpm', ['--filter', 'create-lithent', 'build'], {
  cwd: repo,
  stdio: 'inherit',
});
const artifacts = [];

for (const entry of releasePackages) {
  const cwd = resolve(repo, entry.directory);
  const metadata = JSON.parse(
    await readFile(join(cwd, 'package.json'), 'utf8')
  );
  if (metadata.private || metadata.name !== entry.name)
    throw new Error(`Wrong/private package: ${entry.name}`);
  execFileSync('pnpm', ['pack', '--pack-destination', packs], {
    cwd,
    stdio: 'pipe',
  });
  const archiveName = `${metadata.name.replace(/^@/, '').replaceAll('/', '-')}-${metadata.version}.tgz`;
  const archive = join(packs, archiveName);
  await access(archive);
  const unpacked = join(work, 'unpacked', metadata.name);
  await mkdir(unpacked, { recursive: true });
  execFileSync('tar', [
    '-xzf',
    archive,
    '-C',
    unpacked,
    '--strip-components=1',
  ]);
  const packed = await validatePackedPackage(unpacked, metadata);
  artifacts.push({ ...metadata, archive, archiveName });
  console.log(
    `PASS packed ${packed.name}@${packed.version}: manifest, exports and binaries`
  );
}

const consumer = join(work, 'consumer');
const overrides = Object.fromEntries(
  artifacts.map(p => [p.name, `file:${p.archive}`])
);
const vite = await readJson(resolve(repo, 'node_modules/vite/package.json'));
const fpPack = await readJson(
  resolve(repo, 'packages/fp/node_modules/fp-pack/package.json')
);
const nodeTypes = await readJson(
  resolve(repo, 'node_modules/@types/node/package.json')
);
const basePaths = [
  'lithent',
  'lithent/jsx-runtime',
  'lithent/jsx-dev-runtime',
  'lithent/helper',
  'lithent/devHelper',
  'lithent/ssr',
  'lithent/tag',
  'lithent/ftags',
  'lithent/element',
  'lithent/element/scoped',
  'lithent/test',
  'lithent/agent',
  'lithent/agent/shared',
  'lithent/live',
  'lithent/live/runtime',
  'lithent/live/runtime/fp',
];
const concurrentPaths = ['lithent-concurrent', 'lithent-concurrent/helper'];
const paths = [...basePaths, ...concurrentPaths];
await mkdir(consumer);
await writeFile(
  join(consumer, 'package.json'),
  JSON.stringify(
    {
      private: true,
      type: 'module',
      dependencies: {
        ...overrides,
        'fp-pack': fpPack.version,
        vite: vite.version,
        '@types/node': nodeTypes.version,
      },
    },
    null,
    2
  )
);
// pnpm 12 reads overrides from the workspace settings, not package.json.
await writeFile(
  join(consumer, 'pnpm-workspace.yaml'),
  JSON.stringify({ overrides }, null, 2)
);
execFileSync(
  'pnpm',
  ['install', '--ignore-scripts', '--strict-peer-dependencies'],
  { cwd: consumer, stdio: 'inherit' }
);
await writeFile(
  join(consumer, 'imports.mjs'),
  `
import assert from 'node:assert/strict';
const paths = ${JSON.stringify(paths)};
for (const path of paths) {
  const module = await import(path);
  assert(Object.keys(module).length > 0, path + ' has no exports');
}
const base = await import('lithent');
const concurrent = await import('lithent-concurrent');
const helper = await import('lithent-concurrent/helper');
assert(!('deferRender' in base));
assert.equal(typeof concurrent.deferRender, 'function');
assert.equal(typeof concurrent.whenIdle, 'function');
assert.deepEqual(Object.keys(helper).sort(), ['deferred', 'hasPendingRender', 'ldeferred']);
const element = await import('lithent/element');
assert.deepEqual(Object.keys(element).sort(), ['defineElement', 'emit']);
assert.equal(element.defineElement('no-dom', () => null), undefined);
const elementScoped = await import('lithent/element/scoped');
assert.deepEqual(Object.keys(elementScoped).sort(), ['adoptScopedStyle', 'createScopeRef', 'mergeScopeRef', 'withScopeRef']);
assert.equal(elementScoped.adoptScopedStyle(null, 'data-l-test', 'p{}'), false);
const testing = await import('lithent/test');
assert.deepEqual(Object.keys(testing).sort(), ['act', 'cleanup', 'render']);
assert.throws(() => testing.render(base.h('p', {})), /needs a DOM/);
const shared = await import('lithent/agent/shared');
assert.throws(() => shared.getSharedAgentBridge(), /document/);
const agent = await import('lithent/agent');
assert.deepEqual(Object.keys(agent).sort(), ['AgentScope', 'agentAction', 'agentState', 'connectWebMCP', 'createAgentBridge', 'defaultAgentBridge', 'registerAgentState', 'registerAgentTool', 'useAgentBridge']);
const bridge = agent.createAgentBridge();
assert.equal((await bridge.callTool('missing')).error.code, 'NOT_FOUND');
const stopTool = agent.registerAgentTool(bridge, { name: 'ping', description: 'Ping', run: () => 'pong' });
assert.equal((await bridge.callTool('ping')).value, 'pong');
stopTool();
// No DOM and no WebMCP context: the opt-in adapter is a no-op.
assert.equal(typeof agent.connectWebMCP(bridge), 'function');
const live = await import('lithent/live');
assert.deepEqual(Object.keys(live).sort(), ['defineLiveElement', 'mountLive']);
// No Custom Elements on the server: the opt-in registration declines.
assert.equal(live.defineLiveElement('no-dom-live'), undefined);
const { sandboxRuntimeCode } = await import('lithent/live/runtime');
assert(typeof sandboxRuntimeCode == 'string' && sandboxRuntimeCode.includes('lithentLiveRuntime'));
const { sandboxFpRuntimeCode } = await import('lithent/live/runtime/fp');
assert(sandboxFpRuntimeCode.includes('withGuard'));
assert(!sandboxRuntimeCode.includes('withGuard'));
console.log('PASS isolated installed consumer: all ${paths.length} public import paths and distinct cores');
`
);
execFileSync(process.execPath, ['imports.mjs'], {
  cwd: consumer,
  stdio: 'inherit',
});
await writeFile(
  join(consumer, 'requires.cjs'),
  `
const assert = require('node:assert/strict');
const paths = ${JSON.stringify(paths)};
(async () => {
  // A successful require is insufficient: Node 24 can load the old .js UMD
  // as ESM and return an empty namespace. Assert usable exports and parity.
  for (const path of paths) {
    const commonjs = require(path);
    const esm = await import(path);
    assert(Object.keys(commonjs).length > 0, path + ' has no CommonJS exports');
    assert.deepEqual(Object.keys(commonjs).sort(), Object.keys(esm).sort(), path);
    for (const name of Object.keys(esm))
      assert.equal(typeof commonjs[name], typeof esm[name], path + ':' + name);
  }
  const base = require('lithent');
  const concurrent = require('lithent-concurrent');
  for (const core of [base, concurrent])
    for (const name of ['mount', 'useRenew', 'h', 'render'])
      assert.equal(typeof core[name], 'function', name);
  // Directory resolution bypasses exports and exercises the legacy main field.
  assert.equal(require('./node_modules/lithent'), base);
  assert.equal(require('./node_modules/lithent-concurrent'), concurrent);
  assert(!('deferRender' in base));
  assert.equal(typeof concurrent.deferRender, 'function');
  assert.equal(typeof concurrent.whenIdle, 'function');
  const jsx = require('lithent/jsx-runtime');
  assert.equal(jsx.Fragment, base.Fragment, 'JSX must share the CommonJS core');
  assert.equal(require('lithent/jsx-dev-runtime'), jsx);
  const { state } = require('lithent/helper');
  const { renderToString } = require('lithent/ssr');
  const App = base.mount(renew => {
    const label = state('packed & usable', renew);
    return () => jsx.jsxs(jsx.Fragment, { children: [
      jsx.jsx('p', { children: label.v }),
      jsx.jsx('b', { children: 'CommonJS' }),
    ] });
  });
  assert.equal(renderToString(jsx.jsx(App, {})),
    '<p>packed &amp; usable</p><b>CommonJS</b>');
  const element = require('lithent/element');
  assert.equal(element.defineElement('no-dom', () => null), undefined);
  const elementScoped = require('lithent/element/scoped');
  assert.deepEqual(Object.keys(elementScoped).sort(), ['adoptScopedStyle', 'createScopeRef', 'mergeScopeRef', 'withScopeRef']);
  assert.equal(elementScoped.adoptScopedStyle(null, 'data-l-cjs', '.a{}'), false);
  const testing = require('lithent/test');
  assert.throws(() => testing.render(base.h('p', {})), /needs a DOM/);
  assert.equal(typeof require('lithent/agent/shared').getSharedAgentBridge, 'function');
  const agent = require('lithent/agent');
  const bridge = agent.createAgentBridge();
  const Agentic = base.mount(() => {
    agent.agentAction({ name: 'ping', description: 'Ping', run: () => 'pong' });
    return () => base.h('i', {});
  });
  assert.equal(renderToString(jsx.jsx(agent.AgentScope, { bridge, children: jsx.jsx(Agentic, {}) })), '<i></i>');
  assert.equal(typeof agent.connectWebMCP(bridge), 'function');
  const live = require('lithent/live');
  assert.equal(live.defineLiveElement('no-dom-live'), undefined);
  assert.equal(require('lithent/live/runtime/fp').sandboxFpRuntimeCode, (await import('lithent/live/runtime/fp')).sandboxFpRuntimeCode);
  assert.equal(require('lithent/live/runtime').sandboxRuntimeCode, (await import('lithent/live/runtime')).sandboxRuntimeCode);
  console.log('PASS isolated CommonJS consumer: all ${paths.length} require paths, export parity, main and JSX/helper/SSR integration');
})().catch(error => { console.error(error); process.exitCode = 1; });
`
);
execFileSync(process.execPath, ['requires.cjs'], {
  cwd: consumer,
  stdio: 'inherit',
});
await writeFile(
  join(consumer, 'types.tsx'),
  `
import { h as baseH, mount as baseMount } from 'lithent';
import type { WDom } from 'lithent';
import { h, mount, deferRender, whenIdle } from 'lithent-concurrent';
import { deferred, ldeferred, hasPendingRender } from 'lithent-concurrent/helper';
import { render, act, cleanup } from 'lithent/test';
import {
  agentAction,
  AgentScope,
  createAgentBridge,
  registerAgentState,
  registerAgentTool,
} from 'lithent/agent';
import type { RegisterAgentToolOptions, ToolCallResult } from 'lithent/agent';
import { mountLive, defineLiveElement } from 'lithent/live';
import type { LiveError, LiveHandle } from 'lithent/live';
import { sandboxRuntimeCode } from 'lithent/live/runtime';
import { sandboxFpRuntimeCode } from 'lithent/live/runtime/fp';
import type { State, Computed } from 'lithent-concurrent/helper';
const List = mount(renew => {
  const value: State<string> = deferred('initial', renew);
  const pending: Computed<boolean> = hasPendingRender();
  deferRender(() => { value.v = 'updated'; });
  return () => <p>{value.value}:{String(pending.v)}</p>;
});
const BaseEmpty = baseMount(() => () => true);
const ConcurrentEmpty = mount(() => () => true);
baseH('div', {}, true, false, baseH(BaseEmpty, {}));
h('div', {}, true, false, h(ConcurrentEmpty, {}));
// JSX children and list keys on components: TypeScript 5.8+ checks children
// against the props type, so both come from JSX.IntrinsicAttributes.
const Card = baseMount<{ title: string }>((_r, props, children: WDom[]) => () => (
  <section><h2>{props.title}</h2>{children}</section>
));
const Row = baseMount<{ label: string }>((_r, props) => () => <li>{props.label}</li>);
const Rows = baseMount(() => () => (
  <ul>
    {['a', 'b'].map(label => <Row key={label} label={label} />)}
    <Card title="card"><p>child</p></Card>
    {/* @ts-expect-error component props are still checked */}
    <Row label={1} />
  </ul>
));
// lithent/test: render returns the container; act resolves with its callback's value.
const rendered: { container: HTMLElement; unmount: () => void } = render(<Rows />);
const counted: Promise<number> = act(() => 1);
const waited: Promise<void> = act();
cleanup();
// @ts-expect-error render takes a lithent node, not a string.
render('<p></p>');
// lithent/agent: run arguments are inferred from params; callTool is typed.
const Agentic = baseMount(() => {
  const add = agentAction({
    name: 'add_item',
    description: 'Add an item',
    params: { id: { type: String, required: true }, qty: Number },
    run: ({ id, qty }) => id.length + (qty ?? 0),
  });
  // @ts-expect-error id is required.
  void (() => add({ qty: 1 }));
  return () => <AgentScope bridge={createAgentBridge()}><p>agent</p></AgentScope>;
});
const impBridge = createAgentBridge();
const impOpts = {
  name: 'imp_add',
  description: 'Imperative add',
  params: { id: { type: String, required: true as const } },
  run: ({ id }: { id: string }) => id.length,
} satisfies RegisterAgentToolOptions<{ id: { type: StringConstructor; required: true } }, number>;
const stopImpTool: () => void = registerAgentTool(impBridge, impOpts);
const stopImpInferred: () => void = registerAgentTool(impBridge, {
  name: 'imp_inferred',
  description: 'Inferred params',
  params: { id: { type: String, required: true }, qty: Number },
  run: ({ id, qty }) => id.length + (qty ?? 0),
});
const stopImpState: () => void = registerAgentState(impBridge, 'imp', () => ({ ok: true }));
// @ts-expect-error registerAgentTool omits bridge from options.
void (() => registerAgentTool(impBridge, { name: 'bad', description: 'bad', bridge: impBridge, run: () => 1 }));
const called: Promise<ToolCallResult> = impBridge.callTool('add_item', { id: 'a' });
// lithent/live: typed options and handle; the runtime is a string.
const startWidget = (container: HTMLElement): Promise<LiveHandle> =>
  mountLive({
    code: 'return lmount(() => () => fTags.p({}, "hi"))',
    container,
    runtimeCode: container.dataset.fp ? sandboxFpRuntimeCode : sandboxRuntimeCode,
    theme: { '--brand': '#0064ff' },
    onError: (error: LiveError) => error.hint,
  });
// @ts-expect-error code is required.
void (() => mountLive({ container: document.body }));
const LiveTag = defineLiveElement();
export { List, Rows, ldeferred, whenIdle, rendered, counted, waited, Agentic, stopImpTool, stopImpInferred, stopImpState, called, startWidget, LiveTag };
`
);
await writeFile(
  join(consumer, 'tsconfig.json'),
  JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: true,
      skipLibCheck: true,
      noEmit: true,
      types: [],
      jsx: 'react-jsx',
      jsxImportSource: 'lithent',
    },
    files: ['types.tsx'],
  })
);
execFileSync(
  process.execPath,
  [resolve(repo, 'node_modules/typescript/bin/tsc'), '-p', consumer],
  { cwd: consumer, stdio: 'inherit' }
);
console.log(
  'PASS isolated installed consumer: strict JSX/core/helper declarations'
);

// These fixtures must use native Node resolution, rather than Bundler mode:
// a shared ESM .d.ts can hide behind working .cjs JavaScript until a .cts
// consumer reports TS1479/TS1471. Check declaration dependencies too.
const typeScopes = [
  {
    name: 'base',
    paths: basePaths,
    names: [
      'core',
      'jsx',
      'jsxDev',
      'helper',
      'devHelper',
      'ssr',
      'tag',
      'ftags',
      'element',
      'elementScoped',
      'test',
      'agent',
      'sharedAgent',
      'live',
      'liveRuntime',
      'fpRuntime',
    ],
    state: 'state',
  },
  {
    name: 'concurrent',
    paths: concurrentPaths,
    names: ['core', 'helper'],
    state: 'deferred',
  },
];
for (const scope of typeScopes) {
  if (scope.paths.length !== scope.names.length)
    throw new Error('Missing type fixture name for ' + scope.name);
  const imports = scope.paths
    .map((path, i) => `import * as ${scope.names[i]} from '${path}';`)
    .join('\n');
  const requires = scope.paths
    .map((path, i) => `import ${scope.names[i]} = require('${path}');`)
    .join('\n');
  const usage = `
const App = core.mount<{ initial: number }>((renew, props) => {
  const value: helper.State<number> = helper.${scope.state}(props.initial, renew);
  // @ts-expect-error The state must keep its numeric value type.
  value.value = 'wrong';
  return () => core.h('p', {}, String(value.value));
});
const renew: core.Renew = core.useRenew();
// @ts-expect-error A missing export must not silently become any.
core.missingExport();
// @ts-expect-error useRenew does not accept arguments.
core.useRenew(1);
export { App, renew, ${scope.names.join(', ')} };
`;
  for (const [extension, syntax] of [
    ['mts', imports],
    ['cts', imports],
    ['require.cts', requires],
  ])
    await writeFile(
      join(consumer, `${scope.name}.${extension}`),
      syntax + usage
    );

  for (const resolution of ['Node16', 'NodeNext']) {
    for (const format of ['esm', 'commonjs']) {
      const config = `${scope.name}-${resolution}-${format}.json`;
      await writeFile(
        join(consumer, config),
        JSON.stringify({
          compilerOptions: {
            target: 'ES2022',
            module: resolution,
            moduleResolution: resolution,
            strict: true,
            skipLibCheck: false,
            noEmit: true,
            types: [],
          },
          files:
            format === 'esm'
              ? [`${scope.name}.mts`]
              : [`${scope.name}.cts`, `${scope.name}.require.cts`],
        })
      );
      execFileSync(
        process.execPath,
        [resolve(repo, 'node_modules/typescript/bin/tsc'), '-p', config],
        { cwd: consumer, stdio: 'inherit' }
      );
      console.log(
        `PASS installed ${scope.name}: ${resolution} ${format} declarations (skipLibCheck: false)`
      );
    }
  }
}

const commonjsJsx = join(consumer, 'commonjs-jsx');
// The supported formats can coexist in one program without duplicating the
// global JSX index signature. Keep the property key/value contract unchanged.
await writeFile(
  join(consumer, 'jsx-global-types.mts'),
  `
import type { Props } from 'lithent';
interface Before { [name: string]: Props; }
type Eq<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
export const keys: Eq<keyof Before, keyof JSX.IntrinsicElements> = true;
export const values: Eq<Before[string], JSX.IntrinsicElements[string]> = true;
`
);
for (const resolution of ['Node16', 'NodeNext']) {
  const config = `mixed-${resolution}.json`;
  await writeFile(
    join(consumer, config),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: resolution,
        moduleResolution: resolution,
        strict: true,
        skipLibCheck: false,
        noEmit: true,
        types: [],
      },
      files: [
        'jsx-global-types.mts',
        ...typeScopes.flatMap(scope => [
          `${scope.name}.mts`,
          `${scope.name}.cts`,
          `${scope.name}.require.cts`,
        ]),
      ],
    })
  );
  execFileSync(
    process.execPath,
    [resolve(repo, 'node_modules/typescript/bin/tsc'), '-p', config],
    { cwd: consumer, stdio: 'inherit' }
  );
  console.log(
    `PASS both cores and mixed ESM/CommonJS: ${resolution}, strict JSX globals/key/value types`
  );
}
await mkdir(commonjsJsx);
await writeFile(join(commonjsJsx, 'package.json'), '{"type":"commonjs"}');
await writeFile(
  join(commonjsJsx, 'consumer.tsx'),
  `
import { mount } from 'lithent';
import { state } from 'lithent/helper';
import { renderToString } from 'lithent/ssr';
const App = mount(renew => {
  const label = state('typed CommonJS', renew);
  return () => <p>{label.value}</p>;
});
export const html: string = renderToString(<App />);
`
);
for (const resolution of ['Node16', 'NodeNext']) {
  const config = `tsconfig-${resolution}.json`;
  await writeFile(
    join(commonjsJsx, config),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: resolution,
        moduleResolution: resolution,
        strict: true,
        skipLibCheck: false,
        noEmit: true,
        types: [],
        jsx: 'react-jsx',
        jsxImportSource: 'lithent',
      },
      files: ['consumer.tsx'],
    })
  );
  execFileSync(
    process.execPath,
    [resolve(repo, 'node_modules/typescript/bin/tsc'), '-p', config],
    { cwd: commonjsJsx, stdio: 'inherit' }
  );
  console.log(`PASS installed CommonJS JSX/helper/SSR: ${resolution}`);
}
console.log(`Release tarballs: ${packs}`);
const toolPaths = releasePackages
  .filter(
    p =>
      p.name.startsWith('@lithent/') &&
      p.name !== '@lithent/router' &&
      p.name !== '@lithent/fp'
  )
  .map(p => p.name);
await writeFile(
  join(consumer, 'tools.mjs'),
  `
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const tools = ${JSON.stringify(toolPaths)};
for (const path of tools) {
  const esm = await import(path);
  assert(Object.keys(esm).length > 0, path);
  const variants = [esm];
  if (path !== '@lithent/lithent-template-vite') {
    const cjs = require(path);
    assert.deepEqual(Object.keys(cjs).sort(), Object.keys(esm).sort(), path);
    for (const name of Object.keys(esm)) assert.equal(typeof cjs[name], typeof esm[name], path + ':' + name);
    assert.deepEqual(Object.keys(require('./node_modules/' + path)).sort(), Object.keys(cjs).sort(), path + ' main');
    variants.push(cjs);
  }
  for (const module of variants) {
    if (path === '@lithent/hmr-parser') {
      assert.equal(typeof module.transformWithHmr, 'function');
      assert.equal(typeof module.shouldSkipTransform('const value = 1;'), 'boolean');
    } else if (path === '@lithent/lithent-template-parser') {
      assert.equal(typeof module.compile, 'function');
      assert.equal(typeof module.compile('<div>Hello</div>'), 'object');
    } else {
      assert.equal(typeof module.default, 'function');
      const plugin = module.default(path === '@lithent/lithent-vite' ? { template: true } : {});
      assert(plugin && typeof plugin === 'object', path + ' plugin factory');
    }
  }
}
console.log('PASS 5 isolated tool packages: declared ESM/CJS exports, legacy main and callable factories');
`
);
execFileSync(process.execPath, ['tools.mjs'], {
  cwd: consumer,
  stdio: 'inherit',
});
// Never run the generator's interactive test script in CI.
const generator = JSON.parse(
  await readFile(
    join(consumer, 'node_modules/create-lithent/package.json'),
    'utf8'
  )
);
for (const bin of Object.values(generator.bin)) {
  const help = execFileSync(
    process.execPath,
    [join(consumer, 'node_modules/create-lithent', bin), '--help'],
    {
      cwd: consumer,
      encoding: 'utf8',
      timeout: 30_000,
    }
  );
  if (!/usage/i.test(help))
    throw new Error('Packed generator did not print CLI usage');
}
console.log('PASS installed generator binary --help');
const toolImports = toolPaths
  .map((path, i) => `import * as tool${i} from '${path}';`)
  .join('\n');
const toolUsage = `
import type { PluginOption } from 'vite' with { "resolution-mode": "import" };
const plugin: PluginOption = tool4.default({ template: { include: /\\.lithent$/ } });
// @ts-expect-error Plugin options must not become any.
tool4.default({ template: 42 });
// @ts-expect-error Public package exports must stay typed.
tool0.missingExport();
export { plugin, tool0, tool1, tool2, tool3, tool4 };
`;
await writeFile(join(consumer, 'tools.mts'), toolImports + toolUsage);
// ESM-only template-vite is deliberately consumed as an ESM type import here.
const cjsImports = toolPaths
  .map((path, i) =>
    path === '@lithent/lithent-template-vite'
      ? `import type * as tool${i} from '${path}' with { "resolution-mode": "import" };`
      : `import tool${i} = require('${path}');`
  )
  .join('\n');
await writeFile(join(consumer, 'tools.cts'), cjsImports + toolUsage);
for (const resolution of ['Node16', 'NodeNext']) {
  const config = 'tools-' + resolution + '.json';
  await writeFile(
    join(consumer, config),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        module: resolution,
        moduleResolution: resolution,
        strict: true,
        skipLibCheck: false,
        noEmit: true,
        types: ['node'],
      },
      files: ['tools.mts', 'tools.cts'],
    })
  );
  execFileSync(
    process.execPath,
    [resolve(repo, 'node_modules/typescript/bin/tsc'), '-p', config],
    { cwd: consumer, stdio: 'inherit' }
  );
  console.log(
    'PASS installed tools: ' +
      resolution +
      ' ESM/CJS declarations (skipLibCheck: false)'
  );
}
// @lithent/router: every entry point in ESM and CommonJS with the same
// exports, a server render through the installed lithent (its peer, one core
// instance), and the declarations under Node16/NodeNext and the README's TSX.
const routerEntries = {
  router: '@lithent/router',
  server: '@lithent/router/server',
  routes: '@lithent/router/routes',
  fsRoutes: '@lithent/router/fs-routes',
  vite: '@lithent/router/vite',
  node: '@lithent/router/node',
  devtools: '@lithent/router/devtools',
  agent: '@lithent/router/agent',
  recorder: '@lithent/router/recorder',
  fp: '@lithent/router/fp',
};
const routerPaths = Object.values(routerEntries);
const routerProbe = (load, lithent, ssr, agentLib) => `
  const assert = require('node:assert/strict');
  const paths = ${JSON.stringify(routerPaths)};
  for (const path of paths) {
    const esm = await import(path);
    const cjs = require(path);
    assert(Object.keys(esm).length > 0, path + ' has no exports');
    assert.deepEqual(Object.keys(cjs).sort(), Object.keys(esm).sort(), path);
    for (const name of Object.keys(esm))
      assert.equal(typeof cjs[name], typeof esm[name], path + ':' + name);
  }
  const { h, mount } = ${lithent};
  const { renderToString } = ${ssr};
  const router = ${load}('@lithent/router');
  const { Outlet, href, data } = router;
  const { RouterDevtools } = ${load}('@lithent/router/devtools');
  const routerAgent = ${load}('@lithent/router/agent');
  const { createLithentRecorder } = ${load}('@lithent/router/recorder');
  const server = ${load}('@lithent/router/server');
  for (const name of [
    'RouterDevtools',
    'RouterAgent',
    'connectRouterAgent',
    'defineRouteAgent',
    'createLithentRecorder',
    'createCookie',
    'createCookieSessionStorage',
    'createMemorySessionStorage',
  ])
    assert(!(name in router), name + ' must stay on its own entry point');

  let refresh;
  let loads = 0;
  const Reader = mount(() => {
    refresh = router.useRevalidator();
    const bound = router.createRouterHooks(memory).useRevalidator();
    router.useBeforeUnload(event => event.preventDefault(), { capture: true });
    return () => h('p', {}, refresh.state + '/' + bound.state);
  });
  const memory = router.createMemoryRouter([{
    path: '/', Component: Reader, loader: () => ++loads,
    HydrateFallback: mount(() => () => h('p', {}, 'pending')),
  }]);
  const view = () => renderToString(h(router.RouterProvider, {
    router: memory, fallbackElement: 'provider',
  }));
  assert.equal(view(), '<p>pending</p>');
  await memory.ready();
  assert.equal(view(), '<p>idle/idle</p>');
  const pending = refresh.revalidate();
  assert.equal(refresh.state, 'loading');
  assert.equal(view(), '<p>loading/loading</p>');
  await pending;
  assert.equal(refresh.state, 'idle');
  assert.equal(loads, 2);
  assert.equal(typeof RouterDevtools, 'function');
  assert.equal(renderToString(h(RouterDevtools, { router: memory })), '');
  assert.equal(typeof routerAgent.connectRouterAgent, 'function');
  assert.equal(typeof routerAgent.defineRouteAgent, 'function');
  assert.equal(renderToString(h(routerAgent.RouterAgent, { router: memory })), '');
  const agentBridge = (${agentLib}).createAgentBridge();
  const agentConn = routerAgent.connectRouterAgent(memory, agentBridge);
  assert.equal(agentBridge.getState().router.location.pathname, '/');
  assert(agentBridge.listTools().some(t => t.name === 'router_navigate'));
  agentConn.dispose();
  assert.deepEqual(agentBridge.listTools(), []);
  assert.deepEqual(agentBridge.getState(), {});
  memory.dispose();
  const recorder = createLithentRecorder({ bridge: agentBridge });
  const recorded = recorder.connect(router.createMemoryRouter, [
    { path: '/', loader: () => 'secret' },
  ]);
  await recorded.ready();
  await agentBridge.callTool('missing', {});
  assert.deepEqual(
    recorder.captureTurnTrace().events.map(e => e.kind + ':' + e.result),
    ['navigation:ok', 'loader:ok', 'agentAction:NOT_FOUND']
  );
  assert(!JSON.stringify(recorder.captureTurnTrace()).includes('secret'));
  recorder.dispose();
  recorded.dispose();

  const previous = server.createCookie('sid', { secrets: ['old'] });
  const cookie = server.createCookie('sid', { secrets: ['new', 'old'] });
  const pair = field => field.split(';')[0];
  assert.equal(await cookie.parse(pair(await previous.serialize('legacy'))), 'legacy');
  const store = server.createCookieSessionStorage({ cookie });
  const session = await store.getSession();
  session.set('theme', 'dark');
  session.flash('notice', 'saved');
  const header = pair(await store.commitSession(session));
  assert.equal(await previous.parse(header), null);
  const next = await store.getSession(header);
  assert.equal(next.get('notice'), 'saved');
  const restored = await store.getSession(pair(await store.commitSession(next)));
  assert.equal(restored.get('theme'), 'dark');
  assert.equal(restored.has('notice'), false);
  assert.match(await store.destroySession(restored), /Max-Age=0/);

  const memStore = server.createMemorySessionStorage({ cookie: { name: 'msid', secrets: ['mem-key'] } });
  const memSession = await memStore.getSession();
  assert.equal(memSession.id, '');
  memSession.set('role', 'admin');
  memSession.flash('msg', 'hi');
  const memHeader = pair(await memStore.commitSession(memSession));
  assert.ok(memSession.id.length > 0);
  const memNext = await memStore.getSession(memHeader);
  assert.equal(memNext.get('msg'), 'hi');
  const memAfter = await memStore.getSession(pair(await memStore.commitSession(memNext)));
  assert.equal(memAfter.get('role'), 'admin');
  assert.equal(memAfter.has('msg'), false);
  assert.match(await memStore.destroySession(memAfter), /Max-Age=0/);
  assert.equal((await memStore.getSession(memHeader)).has('role'), false);

  const report = href('/report/:id', { id: 'a b' });
  assert.equal(report, '/report/a%20b');
  const resource = await server.createStaticHandler([{
    path: '/report/:id', loader: ({ params }) => new Response(params.id),
  }]).query(new Request('http://localhost' + report));
  assert.equal(await resource.text(), 'a b');
  const Root = mount(() => () => h('main', {}, h(Outlet, {})));
  const Page = mount((_renew, props) => () => h('p', {}, props.loaderData));
  const routes = [{ path: '/', Component: Root, children: [
    { path: ':name', Component: Page,
      loader: ({ params }) => data('hello ' + params.name, { headers: { ETag: '"page"' } }),
      headers: ({ loaderHeaders }) => loaderHeaders },
  ] }];
  const context = await server.createStaticHandler(routes).query(new Request('http://localhost/router'));
  const html = renderToString(h(server.StaticRouterProvider, { context }));
  assert(html.includes('<main><p>hello router</p></main>'), html);
  assert.equal(context.statusCode, 200);
  assert.equal(context.headers.get('ETag'), '"page"');
  assert.match(server.serializeHydrationData(context), /hello router/);
  const missing = await server.createStaticHandler(routes).query(new Request('http://localhost/a/b'));
  assert.equal(missing.statusCode, 404);
  const { route, index } = ${load}('@lithent/router/routes');
  assert.deepEqual(route('a', 'routes/a.tsx', [index('routes/i.tsx')]),
    { path: 'a', file: 'routes/a.tsx', children: [{ index: true, file: 'routes/i.tsx' }] });
  await assert.rejects(${load}('@lithent/router/fs-routes').flatRoutes(), /vite plugin/);
  const plugin = ${load}('@lithent/router/vite').default();
  assert.equal(plugin.name, 'lithent-router');
  const http = require('node:http');
  const node = ${load}('@lithent/router/node');
  const served = http.createServer(async (req, res) => {
    const found = await server.createStaticHandler(routes).query(node.toRequest(req, res));
    await node.sendResponse(res, new Response(renderToString(h(server.StaticRouterProvider, { context: found })), {
      status: found.statusCode, headers: { 'content-type': 'text/html' } }));
  });
  await new Promise(done => served.listen(0, '127.0.0.1', done));
  const page = await fetch('http://127.0.0.1:' + served.address().port + '/node');
  assert.equal(page.status, 200);
  assert((await page.text()).includes('<p>hello node</p>'));
  await new Promise(done => served.close(done));
`;
await writeFile(
  join(consumer, 'router.mjs'),
  `import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const imported = {};
for (const path of ${JSON.stringify(routerPaths)}) imported[path] = await import(path);
const load = path => imported[path];
${routerProbe('load', "await import('lithent')", "await import('lithent/ssr')", "await import('lithent/agent')")}
console.log('PASS installed router (ESM): ${routerPaths.length} entry points, CommonJS parity, hooks, fallback, sessions, devtools SSR, node:http');
`
);
execFileSync(process.execPath, ['router.mjs'], {
  cwd: consumer,
  stdio: 'inherit',
});
await writeFile(
  join(consumer, 'router.cjs'),
  `(async () => {
${routerProbe('require', "require('lithent')", "require('lithent/ssr')", "require('lithent/agent')")}
  // Directory resolution bypasses exports and exercises the legacy main field.
  assert.equal(require('./node_modules/@lithent/router'), require('@lithent/router'));
  console.log('PASS installed router (CommonJS): hooks, fallback, sessions, devtools SSR, legacy main');
})().catch(error => { console.error(error); process.exitCode = 1; });
`
);
execFileSync(process.execPath, ['router.cjs'], {
  cwd: consumer,
  stdio: 'inherit',
});
// Resolve the installed package, including its sideEffects metadata.
const productionRouter = (extra, minifyIdentifiers) => {
  const { outputFiles } = buildSync({
    stdin: {
      contents: `export { createBrowserRouter, RouterProvider, Link } from '@lithent/router';
${extra}`,
      resolveDir: consumer,
    },
    bundle: true,
    write: false,
    minifySyntax: true,
    minifyWhitespace: true,
    minifyIdentifiers,
    format: 'esm',
    external: ['lithent', 'lithent/*'],
    define: {
      'import.meta.env.DEV': 'false',
      'process.env.NODE_ENV': '"production"',
    },
  });
  return outputFiles[0].text;
};
// With names kept the code must be the same. Among names used equally often,
// the minifier can pick others for the same code, so there the size counts.
const ordinary = productionRouter('', false);
const ordinarySize = productionRouter('', true).length;
for (const entry of [
  "import { RouterDevtools } from '@lithent/router/devtools'; if (import.meta.env.DEV) window.panel = RouterDevtools;",
  "if (import.meta.env.DEV) import('@lithent/router/devtools');",
  "import { createLithentRecorder } from '@lithent/router/recorder'; if (import.meta.env.DEV) createLithentRecorder();",
]) {
  if (
    productionRouter(entry, false) !== ordinary ||
    productionRouter(entry, true).length !== ordinarySize
  )
    throw new Error('Unused code changed the production bundle: ' + entry);
}
console.log(
  'PASS installed router: DEV-gated static and dynamic imports add 0B'
);

const routerNames = Object.keys(routerEntries);
const routerUsage = `
const loader = ({ params }: router.LoaderFunctionArgs) => ({ title: params.name! });
const props = {} as router.RouteProps<typeof loader>;
const title: string = props.loaderData.title;
// @ts-expect-error loader data keeps its type.
const wrong: number = props.loaderData.title;
const memory = router.createMemoryRouter([{ path: '/', loader }]);
const fallback: router.RouteModule = { HydrateFallback: () => null };
const route: router.RouteObject = { path: '/', HydrateFallback: fallback.HydrateFallback };
const provider: router.RouterProviderProps = { router: memory, fallbackElement: 'pending' };
const refresh: router.Revalidator = router.useRevalidator();
const state: 'idle' | 'loading' = refresh.state;
const task: Promise<void> = router.createRouterHooks(memory).useRevalidator().revalidate();
router.useBeforeUnload(event => event.preventDefault(), { capture: true });
// @ts-expect-error Revalidation takes no route argument.
refresh.revalidate('report');
const panel: devtools.RouterDevtoolsProps = { router: memory };
devtools.RouterDevtools(panel);
// @ts-expect-error The inspector expects a router instance.
devtools.RouterDevtools({ router: 'report' });
const agentHandle = agent.defineRouteAgent({
  title: 'Home',
  exposeLoaderData: ['title'],
});
const agentConn: agent.RouterAgentConnection = agent.connectRouterAgent(memory);
agentConn.dispose();
agent.RouterAgent({ router: memory, scopeId: 'main' });
// @ts-expect-error connectRouterAgent expects a router instance.
agent.connectRouterAgent('invalid');
const flight: recorder.LithentRecorder = recorder.createLithentRecorder({
  maxEvents: 50,
  onError: async error => console.log(error),
});
const recorded: router.Router = flight.connect(
  router.createMemoryRouter,
  [{ path: '/', loader }],
  { initialEntries: ['/'] }
);
const trace: recorder.LithentRecorderTrace = flight.captureTurnTrace();
// @ts-expect-error The options of the router keep their types.
flight.connect(router.createMemoryRouter, [], { initialEntries: 1 });
const cookie: server.Cookie = server.createCookie('sid', { secrets: ['key'] });
const store: server.CookieSessionStorage = server.createCookieSessionStorage({ cookie });
const memStore: server.SessionStorage = server.createMemorySessionStorage({ cookie, maxEntries: 500 });
async function save(header: string | null): Promise<string> {
  const session: server.Session = await store.getSession(header);
  const memSession: server.Session = await memStore.getSession(header);
  const sessionId: string = memSession.id;
  session.flash('notice', sessionId || 'saved');
  return store.commitSession(session, { maxAge: 60 });
}
// @ts-expect-error Cookie expiry is a number of seconds.
cookie.serialize('value', { maxAge: '60' });
// @ts-expect-error Session helpers are server-only.
router.createCookieSessionStorage({ cookie });
// @ts-expect-error Memory session helper is server-only.
router.createMemorySessionStorage({ cookie });
const path = router.href('/report/:id', { id: '1' });
const headers: router.HeadersFunction = ({ parentHeaders }) => parentHeaders;
const handler: server.StaticHandler = server.createStaticHandler([{ path, headers }]);
const entries: routes.RouteConfigEntry[] = [routes.route('a', 'routes/a.tsx')];
const flat: Promise<routes.RouteConfigEntry[]> = fsRoutes.flatRoutes({ rootDirectory: 'routes' });
const plugin = vite.default({ appDirectory: 'app' });
// @ts-expect-error Plugin options must not become any.
vite.default({ appDirectory: 1 });
const toRequest: (req: import('node:http').IncomingMessage) => Request = node.toRequest;
// @ts-expect-error A missing export must not silently become any.
router.missingExport();
export { title, wrong, memory, handler, entries, flat, plugin, toRequest, agentHandle };
`;
await writeFile(
  join(consumer, 'router-types.mts'),
  routerPaths
    .map((path, i) => `import * as ${routerNames[i]} from '${path}';`)
    .join('\n') + routerUsage
);
await writeFile(
  join(consumer, 'router-types.cts'),
  routerPaths
    .map((path, i) => `import ${routerNames[i]} = require('${path}');`)
    .join('\n') + routerUsage
);
for (const resolution of ['Node16', 'NodeNext']) {
  const config = 'router-' + resolution + '.json';
  await writeFile(
    join(consumer, config),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        lib: ['ES2022', 'DOM'],
        module: resolution,
        moduleResolution: resolution,
        strict: true,
        skipLibCheck: false,
        noEmit: true,
        types: ['node'],
      },
      files: ['router-types.mts', 'router-types.cts'],
    })
  );
  execFileSync(
    process.execPath,
    [resolve(repo, 'node_modules/typescript/bin/tsc'), '-p', config],
    { cwd: consumer, stdio: 'inherit' }
  );
  console.log(
    'PASS installed router: ' +
      resolution +
      ` ESM/CJS declarations of ${routerPaths.length} entry points (skipLibCheck: false)`
  );
}
// The README's data mode example, as an app compiles it.
const readme = await readFile(
  resolve(repo, 'packages/router/README.md'),
  'utf8'
);
const readmeExample = readme.match(/## Data mode\n\n```tsx\n([\s\S]*?)```/);
if (!readmeExample) throw new Error('Router README data mode example missing');
await writeFile(join(consumer, 'router-readme.tsx'), readmeExample[1]);
// The virtual routes module, typed through @lithent/router/virtual.
await writeFile(
  join(consumer, 'router-virtual.ts'),
  `/// <reference types="@lithent/router/virtual" />
import routes from 'virtual:lithent-router/routes';
import type { RouteObject } from '@lithent/router';
export const typed: RouteObject[] = routes;
// @ts-expect-error The routes are route objects, not strings.
export const wrong: string[] = routes;
`
);
await writeFile(
  join(consumer, 'about.tsx'),
  "import { mount } from 'lithent';\nexport default mount(() => () => <p>about</p>);\n"
);
await writeFile(
  join(consumer, 'router-readme.json'),
  JSON.stringify({
    compilerOptions: {
      target: 'ES2022',
      lib: ['ES2022', 'DOM'],
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: true,
      skipLibCheck: false,
      noEmit: true,
      types: [],
      jsx: 'react-jsx',
      jsxImportSource: 'lithent',
    },
    files: ['router-readme.tsx', 'about.tsx', 'router-virtual.ts'],
  })
);
execFileSync(
  process.execPath,
  [
    resolve(repo, 'node_modules/typescript/bin/tsc'),
    '-p',
    'router-readme.json',
  ],
  { cwd: consumer, stdio: 'inherit' }
);
console.log(
  'PASS installed router: README data mode example and the virtual routes type compile'
);
// @lithent/fp: verify both entry points in ESM and CommonJS, SSR render through
// the installed lithent core, and strict Node16/NodeNext declarations.
await writeFile(
  join(consumer, 'fp.mjs'),
  `
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { h } from 'lithent';
import { renderToString } from 'lithent/ssr';
import { pipe } from 'fp-pack';
const require = createRequire(import.meta.url);
for (const path of ['@lithent/fp', '@lithent/fp/behaviors']) {
  const esm = await import(path);
  const cjs = require(path);
  assert(Object.keys(esm).length > 0, path + ' has no exports');
  assert.deepEqual(Object.keys(cjs).sort(), Object.keys(esm).sort(), path);
  for (const name of Object.keys(esm))
    assert.equal(typeof cjs[name], typeof esm[name], path + ':' + name);
}
const { component, withState, render } = await import('@lithent/fp');
const Counter = component(init =>
  pipe(
    init,
    withState('count', 2),
    render(c => h('p', {}, 'v' + c.count.v))
  )
);
assert.equal(renderToString(h(Counter, {})), '<p>v2</p>');
console.log('PASS installed @lithent/fp: ESM/CJS parity and SSR render');
`
);
execFileSync(process.execPath, ['fp.mjs'], { cwd: consumer, stdio: 'inherit' });
await writeFile(
  join(consumer, 'fp.mts'),
  `
import { h } from 'lithent';
import { pipe } from 'fp-pack';
import { component, withState, withStore, withDerived, render } from '@lithent/fp';
import { withPagination, withDebounce, withKeyboardShortcut } from '@lithent/fp/behaviors';
const Demo = component(init =>
  pipe(
    init,
    withState('n', 1),
    withDerived('doubled', c => c.n.v * 2),
    render(c => h('span', {}, String(c.doubled.v)))
  )
);
export { Demo, withStore, withPagination, withDebounce, withKeyboardShortcut };
`
);
await writeFile(
  join(consumer, 'fp.cts'),
  `
import lithent = require('lithent');
import fp = require('@lithent/fp');
import behaviors = require('@lithent/fp/behaviors');
export { lithent, fp, behaviors };
`
);
for (const resolution of ['Node16', 'NodeNext']) {
  const config = 'fp-' + resolution + '.json';
  await writeFile(
    join(consumer, config),
    JSON.stringify({
      compilerOptions: {
        target: 'ES2022',
        lib: ['ES2022', 'DOM'],
        module: resolution,
        moduleResolution: resolution,
        strict: true,
        skipLibCheck: false,
        noEmit: true,
        types: ['node'],
      },
      files: ['fp.mts', 'fp.cts'],
    })
  );
  execFileSync(
    process.execPath,
    [resolve(repo, 'node_modules/typescript/bin/tsc'), '-p', config],
    { cwd: consumer, stdio: 'inherit' }
  );
  console.log(
    'PASS installed @lithent/fp: ' +
      resolution +
      ' ESM/CJS declarations (skipLibCheck: false)'
  );
}
// A manifest means every archive in this set passed runtime and type consumers.
const packages = [];
for (const artifact of artifacts)
  packages.push({
    name: artifact.name,
    version: artifact.version,
    archive: artifact.archiveName,
    ...(await fileIdentity(artifact.archive)),
  });
await writeFile(
  join(packs, 'manifest.json'),
  JSON.stringify(
    { schemaVersion: 1, source: sourceIdentity(repo), packages },
    null,
    2
  ) + '\n'
);
console.log(
  `ALL PASS (${artifacts.length} prepared packages; nothing published)`
);
