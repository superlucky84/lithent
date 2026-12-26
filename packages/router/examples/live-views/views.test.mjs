import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openViews } from './app/storage.server.mjs';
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
  });
  assert.equal(
    readFileSync(path, 'utf8'),
    readFileSync(new URL('./app/routes/summary.tsx', import.meta.url), 'utf8')
  );
});
