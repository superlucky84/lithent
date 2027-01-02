import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cpSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openViews, load, act } from './app/storage.server.mjs';
import {
  LIVE_SYMBOL_MANIFEST,
  collectFreeIdentifiers,
  promote,
  runPromoteCli,
  viewImports,
} from './promote.mjs';

const post = (operation, origin = 'https://app.test') =>
  new Request('https://app.test/views/sample', {
    method: 'POST',
    headers: { origin },
    body: new URLSearchParams({ operation }),
  });
const source = '(_input, deps) => fTags.p({}, String(deps.count))';
function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'lithent-view-'));
  mkdirSync(join(root, 'app/routes'), { recursive: true });
  t.after(() => rmSync(root, { recursive: true, force: true }));
  return root;
}
test('saves approved capabilities and isolates owners after reopening SQLite', async t => {
  const path = join(fixture(t), 'db.sqlite');
  const first = openViews(path);
  first.save('alice', 'sample', source, ['readCount', 'increment']);
  first.save('bob', 'sample', source, []);
  first.close();
  const db = openViews(path);
  t.after(db.close);
  assert.throws(() => db.load('eve', 'sample'), { status: 404 });
  assert.throws(() => db.save('alice', 'other', source, ['admin']), {
    status: 403,
  });
  await assert.rejects(db.act('bob', 'sample', post('increment')), {
    status: 403,
  });
  await assert.rejects(
    db.act('alice', 'sample', post('increment', 'https://unrelated.test')),
    { status: 403 }
  );
  await assert.rejects(db.act('alice', 'sample', post('remove')), {
    status: 400,
  });
  await db.act('alice', 'sample', post('increment'));
  assert.deepEqual(db.load('alice', 'sample').deps, { count: 1 });
  assert.deepEqual(db.load('bob', 'sample').deps, {});
  db.save('alice', 'sample', source, ['readCount']);
  await assert.rejects(db.act('alice', 'sample', post('increment')), {
    status: 403,
  });
});
test('promotion verifies the exact source, regenerates types and never overwrites a route', async t => {
  const appRoot = fixture(t);
  const db = openViews(':memory:');
  t.after(db.close);
  db.save('demo', 'sample', source, []);
  const opts = {
    id: 'sample',
    name: 'overview',
    reviewed: source,
    appRoot,
    db,
    generate: async () => {},
    check: async (_, __, code) => code,
  };
  await assert.rejects(
    promote({ ...opts, reviewed: 'not approved' }),
    /differs/
  );
  await assert.rejects(promote({ ...opts, name: '../oops' }), /Invalid/);
  await assert.rejects(
    promote({
      ...opts,
      generate: async () => {
        throw Error('types');
      },
    }),
    /types/
  );
  const { path } = await promote(opts);
  assert.ok(
    readFileSync(path, 'utf8').includes('fTags.p({}, String(deps.count))')
  );
  await assert.rejects(promote(opts), { code: 'EEXIST' });
});

test('promotion preserves live styles verbatim in *.scoped.css and rolls back on failure', async t => {
  const appRoot = fixture(t);
  const db = openViews(':memory:');
  t.after(db.close);
  const styledSource =
    "(_input, deps) => fTags.article({ class: 'card' }, String(deps.count))";
  const css = '.card { display: grid; gap: var(--space-3); }';
  db.save('demo', 'styled', styledSource, []);

  await assert.rejects(
    promote({
      id: 'styled',
      name: 'bad-styled',
      reviewed: styledSource,
      styles: [css],
      appRoot,
      db,
      generate: async () => {
        throw Error('typegen failed');
      },
      check: async (_, __, code) => code,
    }),
    /typegen failed/
  );
  assert.equal(
    existsSync(join(appRoot, 'app/routes/bad-styled.scoped.css')),
    false
  );

  const {
    path: routePath,
    cssPath,
    files,
  } = await promote({
    id: 'styled',
    name: 'styled-card',
    reviewed: styledSource,
    styles: [css],
    appRoot,
    db,
    generate: async () => {},
    check: async (_, __, code) => code,
  });
  const routeCode = readFileSync(routePath, 'utf8');
  const expectedCssPath = join(appRoot, 'app/routes/styled-card.scoped.css');
  assert.equal(cssPath, expectedCssPath);
  assert.deepEqual(files, [routePath, expectedCssPath]);
  assert.ok(routeCode.includes("import './styled-card.scoped.css';"));
  assert.equal(readFileSync(expectedCssPath, 'utf8'), `${css}\n`);
});

test('the checked-in SSR example matches the reviewed orders pipeline', async t => {
  const db = openViews(':memory:');
  t.after(db.close);
  const reviewed = readFileSync(
    new URL('./orders.js.txt', import.meta.url),
    'utf8'
  );
  db.save('demo', 'orders', reviewed.trim(), ['readCount', 'increment']);
  const { path } = await promote({
    id: 'orders',
    name: 'summary',
    reviewed,
    appRoot: fixture(t),
    db,
    generate: async () => {},
    check: async (_, __, code) => code,
  });
  assert.equal(
    readFileSync(path, 'utf8'),
    readFileSync(new URL('./app/routes/summary.tsx', import.meta.url), 'utf8')
  );
});

test('real typegen and strict checking recover after failure and infer Live helpers', async t => {
  const root = mkdtempSync(join(import.meta.dirname, '../views-check-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const file of ['app', 'tsconfig.json'])
    cpSync(join(import.meta.dirname, file), join(root, file), {
      recursive: true,
    });
  const db = openViews(':memory:');
  t.after(db.close);
  const run = reviewed => {
    db.save('demo', 'sample', reviewed, []);
    return promote({
      db,
      id: 'sample',
      name: 'report',
      appRoot: root,
      reviewed,
    });
  };
  await assert.rejects(
    run('(_input, deps) => missingHelper(deps)'),
    /missingHelper/
  );
  assert.equal(existsSync(join(root, 'app/routes/report.tsx')), false);
  assert.equal(
    existsSync(
      join(root, '.lithent-router/types/app/routes/+types/report.d.ts')
    ),
    false
  );
  const { path } = await run(`(_input,deps)=>{
 const label=n=>'Orders '+n;
 return fTags.div({},fFragment(fTags.p({},label(deps.count))));
 }`);
  const code = readFileSync(path, 'utf8');
  assert.match(code, /import { fTags, fFragment }/);
  assert.match(code, /label = \(n: /);
});

test('the demo identity is unavailable outside local development', async t => {
  const remote = new Request('https://app.test/views/sample');
  assert.throws(() => load('sample', remote), { status: 403 });
  await assert.rejects(act('sample', remote), { status: 403 });
  const previous = process.env.NODE_ENV;
  t.after(() => {
    if (previous === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previous;
  });
  process.env.NODE_ENV = 'production';
  const local = new Request('http://127.0.0.1/views/sample');
  assert.throws(() => load('sample', local), { status: 403 });
  await assert.rejects(act('sample', local), { status: 403 });
});

test('viewImports extracts only free identifiers and matches live runtime symbol manifest', () => {
  const shadowed = `(_input, deps) => {
    const state = deps.mount;
    const render = (effect) => ({ store: effect, fTags });
    const obj = { set x(lstate) { return lstate; } };
    const C = class computed { constructor(withState) { this.v = withState; this.self = computed; } };
    if (deps.count) { var lstore = 1; }
    return render(state + lstore + (new C(obj)).v).fTags.p({}, String(deps.count));
  }`;
  const free = collectFreeIdentifiers(shadowed);
  assert.equal(free.has('fTags'), true);
  assert.equal(free.has('state'), false);
  assert.equal(free.has('mount'), false);
  assert.equal(free.has('render'), false);
  assert.equal(free.has('effect'), false);
  assert.equal(free.has('store'), false);
  assert.equal(free.has('lstate'), false);
  assert.equal(free.has('computed'), false);
  assert.equal(free.has('withState'), false);
  assert.equal(free.has('lstore'), false);

  // Outer references in default-param / const initializers MUST remain free even when shadowed in body/self
  const outerInit = `(_input, deps, x = state) => {
    const state = x;
    const computed = computed(() => state);
    return fTags.p({}, String(computed) + String(deps.count));
  }`;
  const freeOuter = collectFreeIdentifiers(outerInit);
  assert.equal(freeOuter.has('state'), true);
  assert.equal(freeOuter.has('computed'), true);
  assert.equal(freeOuter.has('fTags'), true);

  const imports = viewImports(shadowed);
  assert.ok(imports.includes("import { fTags } from 'lithent/ftags';"));
  assert.ok(!imports.includes('state'));
  assert.ok(!imports.includes('mount'));
  assert.ok(!imports.includes('render'));
  assert.ok(!imports.includes('effect'));
  assert.ok(!imports.includes('store'));
  assert.ok(!imports.includes('computed'));
  assert.ok(!imports.includes('withState'));

  // Verify LIVE_SYMBOL_MANIFEST stays synchronized with live/src/runtime/{fpSymbols,symbols}.ts
  const manifestSymbols = new Set(
    LIVE_SYMBOL_MANIFEST.flatMap(([, names]) => names)
  );
  for (const rel of ['fpSymbols.ts', 'symbols.ts']) {
    const text = readFileSync(
      new URL('../../../../live/src/runtime/' + rel, import.meta.url),
      'utf8'
    );
    const importMatches = [
      ...text.matchAll(/import\s*\{([^}]+)\}\s*from\s*'([^'.][^']*)'/g),
    ];
    for (const [, rawNames, mod] of importMatches) {
      if (mod.startsWith('@/')) continue;
      for (const name of rawNames
        .split(',')
        .map(s => s.trim())
        .filter(Boolean)) {
        assert.ok(
          manifestSymbols.has(name),
          `Expected LIVE_SYMBOL_MANIFEST to include ${name} from ${mod}`
        );
      }
    }
  }
});

test('runPromoteCli enforces --pr git preconditions and stages exact promoted files', async () => {
  const mkDeps = gitState => {
    const calls = [];
    const promotedOpts = [];
    let closed = false;
    return {
      calls,
      promotedOpts,
      isClosed: () => closed,
      deps: {
        run: (cmd, ...args) => {
          calls.push([cmd, ...args]);
          if (cmd === 'git' && args[0] === 'status') return gitState.status;
          if (cmd === 'git' && args[0] === 'branch') return gitState.branch;
          if (cmd === 'git' && args[0] === 'rev-parse' && args[1] === 'HEAD')
            return gitState.head;
          if (
            cmd === 'git' &&
            args[0] === 'rev-parse' &&
            args[1] === 'origin/main'
          )
            return gitState.main;
          if (cmd === 'gh' && args[0] === 'pr')
            return 'https://github.com/example/repo/pull/42\n';
          return '';
        },
        openDb: () => ({
          close: () => {
            closed = true;
          },
        }),
        readFile: f =>
          f.endsWith('.css') ? '.card { gap: var(--space-2); }' : source,
        promoteFn: async opts => {
          promotedOpts.push(opts);
          const path = '/tmp/app/routes/overview.tsx';
          const cssPath = opts.styles?.length
            ? '/tmp/app/routes/overview.scoped.css'
            : null;
          return {
            path,
            cssPath,
            files: cssPath ? [path, cssPath] : [path],
          };
        },
        log: () => {},
      },
    };
  };

  // Dirty checkout rejected
  await assert.rejects(
    runPromoteCli(
      ['orders', 'overview', 'orders.js.txt', '--pr'],
      mkDeps({
        status: ' M dirty.ts',
        branch: 'promote/overview',
        head: 'abc',
        main: 'abc',
      }).deps
    ),
    /clean checkout/
  );

  // Wrong branch rejected
  await assert.rejects(
    runPromoteCli(
      ['orders', 'overview', 'orders.js.txt', '--pr'],
      mkDeps({ status: '', branch: 'main', head: 'abc', main: 'abc' }).deps
    ),
    /promote\/overview/
  );

  // Non-origin/main HEAD rejected
  await assert.rejects(
    runPromoteCli(
      ['orders', 'overview', 'orders.js.txt', '--pr'],
      mkDeps({
        status: '',
        branch: 'promote/overview',
        head: 'def',
        main: 'abc',
      }).deps
    ),
    /origin\/main/
  );

  // Clean checkout with --styles and --pr passes styles, stages BOTH files, commits, pushes, opens PR
  const ok = mkDeps({
    status: '',
    branch: 'promote/overview',
    head: 'abc',
    main: 'abc',
  });
  const result = await runPromoteCli(
    ['orders', 'overview', 'orders.js.txt', '--styles', 'orders.css', '--pr'],
    ok.deps
  );
  assert.equal(ok.isClosed(), true);
  assert.deepEqual(ok.promotedOpts[0].styles, [
    '.card { gap: var(--space-2); }',
  ]);
  assert.deepEqual(result.files, [
    '/tmp/app/routes/overview.tsx',
    '/tmp/app/routes/overview.scoped.css',
  ]);
  assert.ok(result.prUrl?.includes('/pull/42'));
  assert.ok(
    ok.calls.some(
      c =>
        c[0] === 'git' &&
        c[1] === 'add' &&
        c.includes('/tmp/app/routes/overview.scoped.css')
    )
  );
  assert.ok(
    ok.calls.some(c => c[0] === 'gh' && c[1] === 'pr' && c[2] === 'create')
  );

  // Non-PR mode with --styles also returns exact created files (including .scoped.css)
  const localOk = mkDeps({
    status: '',
    branch: 'main',
    head: 'abc',
    main: 'abc',
  });
  const localRes = await runPromoteCli(
    ['orders', 'overview', 'orders.js.txt', '--styles', 'orders.css'],
    localOk.deps
  );
  assert.equal(localRes.prUrl, null);
  assert.deepEqual(localRes.files, [
    '/tmp/app/routes/overview.tsx',
    '/tmp/app/routes/overview.scoped.css',
  ]);
});
