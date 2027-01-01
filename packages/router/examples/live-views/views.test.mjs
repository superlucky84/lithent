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
import { promote } from './promote.mjs';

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
  const path = await promote(opts);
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

  const routePath = await promote({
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
  const cssPath = join(appRoot, 'app/routes/styled-card.scoped.css');
  assert.ok(routeCode.includes("import './styled-card.scoped.css';"));
  assert.equal(readFileSync(cssPath, 'utf8'), `${css}\n`);
});

test('the checked-in SSR example matches the reviewed orders pipeline', async t => {
  const db = openViews(':memory:');
  t.after(db.close);
  const reviewed = readFileSync(
    new URL('./orders.js.txt', import.meta.url),
    'utf8'
  );
  db.save('demo', 'orders', reviewed.trim(), ['readCount', 'increment']);
  const path = await promote({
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
  const path = await run(`(_input,deps)=>{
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
