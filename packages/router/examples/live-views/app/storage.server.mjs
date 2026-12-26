import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { homedir } from 'node:os';

const fail = status => {
  throw new Response(null, { status });
};
const validId = id =>
  typeof id === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(id);
const allowed = new Set(['readCount', 'increment']);
function permissions(names) {
  if (!Array.isArray(names) || names.some(name => !allowed.has(name)))
    fail(403);
  return new Set(names);
}

// The local demo is single-user. Bind the owner to your authenticated session
// in a multi-user host. Keep the database outside the Vite root.
export function openViews(
  path = process.env.VIEWS_DB ?? join(homedir(), '.lithent-views.sqlite')
) {
  const db = new DatabaseSync(path);
  db.exec(
    'CREATE TABLE IF NOT EXISTS views(owner TEXT, id TEXT, source TEXT NOT NULL, grants TEXT NOT NULL, count INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(owner,id))'
  );
  const find = db.prepare(
    'SELECT source, grants, count FROM views WHERE owner=? AND id=?'
  );
  function record(owner, id) {
    if (!owner || !validId(id)) fail(404);
    const row = find.get(owner, id);
    if (!row) fail(404);
    return {
      source: String(row.source),
      grants: permissions(JSON.parse(String(row.grants))),
      count: Number(row.count),
    };
  }
  return {
    close: () => db.close(),
    // Called only by a trusted host. Never accept grants from a widget.
    save(owner, id, source, grants) {
      if (
        !owner ||
        !validId(id) ||
        typeof source !== 'string' ||
        !source.trim() ||
        Buffer.byteLength(source) > 65536
      )
        fail(400);
      db.prepare(
        'INSERT INTO views(owner,id,source,grants) VALUES(?,?,?,?) ON CONFLICT(owner,id) DO UPDATE SET source=excluded.source,grants=excluded.grants'
      ).run(owner, id, source, JSON.stringify([...permissions(grants)]));
    },
    load(owner, id) {
      const { source, grants, count } = record(owner, id);
      return {
        source,
        deps: grants.has('readCount') ? { count } : {},
        canIncrement: grants.has('increment'),
      };
    },
    async act(owner, id, request) {
      if (
        request.method !== 'POST' ||
        request.headers.get('origin') !== new URL(request.url).origin
      )
        fail(403);
      const data = await request.formData();
      if (data.get('operation') !== 'increment') fail(400);
      const updated = db
        .prepare(
          "UPDATE views SET count=count+1 WHERE owner=? AND id=? AND EXISTS(SELECT 1 FROM json_each(grants) WHERE value='increment')"
        )
        .run(owner, id);
      if (!updated.changes) fail(403);
      return { ok: true };
    },
  };
}

// Only the loopback development server has a demo identity. Replace this
// resolver with a verified session lookup before deploying the example.
function ownerFor(request) {
  if (
    process.env.NODE_ENV === 'production' ||
    new URL(request.url).hostname !== '127.0.0.1'
  )
    fail(403);
  return 'demo';
}

export function load(id, request) {
  const owner = ownerFor(request);
  const db = openViews();
  try {
    return db.load(owner, id);
  } finally {
    db.close();
  }
}
export async function act(id, request) {
  const owner = ownerFor(request);
  const db = openViews();
  try {
    await db.act(owner, id, request);
    return new Response(null, {
      status: 303,
      headers: { Location: new URL(request.url).pathname },
    });
  } finally {
    db.close();
  }
}
