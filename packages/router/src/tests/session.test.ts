// @vitest-environment node
import { expect, it, vi } from 'vitest';
import {
  createCookie,
  createCookieSessionStorage,
  createMemorySessionStorage,
  createStaticHandler,
} from '../server';

it('keeps request-local values and consumes flash once after a signed round trip', async () => {
  const cookie = createCookie('__Host-sid', {
    secure: true,
    httpOnly: true,
    secrets: ['one'],
  });
  const store = createCookieSessionStorage({ cookie });
  const a = await store.getSession(null);
  expect(a.id).toBe('');
  a.set('theme', 'light');
  a.flash('theme', 'dark');
  a.flash('__proto__', false);
  a.set('constructor', 0);
  expect((await store.getSession()).has('theme')).toBe(false);
  const field = await store.commitSession(a);
  expect(field).toContain('HttpOnly');
  const pair = field.split(';')[0];
  const b = await store.getSession('x=1; ' + pair);
  expect(b.has('theme')).toBe(true);
  expect(b.get('theme')).toBe('dark');
  expect(b.get('theme')).toBe('light');
  expect(b.get('__proto__')).toBe(false);
  expect(b.has('__proto__')).toBe(false);
  expect(b.get('constructor')).toBe(0);
  b.flash('constructor', 'remove');
  b.unset('constructor');
  const c = await store.getSession(await store.commitSession(b));
  expect(c.get('theme')).toBe('light');
  expect(c.has('constructor')).toBe(false);
  expect(c.get('__proto__')).toBeUndefined();
  expect((await store.getSession(pair + 'x')).has('theme')).toBe(false);
  expect(
    (await store.getSession(await cookie.serialize({ values: 'bad' }))).has(
      'theme'
    )
  ).toBe(false);
});

it('rotates keys in middleware and expires the original cookie scope', async () => {
  const old = createCookieSessionStorage({
    cookie: { name: 'sid', secrets: ['old'] },
  });
  const storage = createCookieSessionStorage({
    cookie: { name: 'sid', path: '/app', maxAge: 600, secrets: ['new', 'old'] },
  });
  const a = await old.getSession();
  a.set('user', 'kim');
  a.flash('notice', 'hello');
  const handler = createStaticHandler([
    {
      path: '/app',
      middleware: [
        async ({ request }, next) => {
          const session = await storage.getSession(
            request.headers.get('Cookie')
          );
          const response = await next();
          response.headers.set('X-Notice', String(session.get('notice')));
          response.headers.append(
            'Set-Cookie',
            await storage.commitSession(session)
          );
          return response;
        },
      ],
      loader: () => new Response('ok'),
    },
  ]);
  const response = (await handler.query(
    new Request('https://example.test/app', {
      headers: { Cookie: (await old.commitSession(a)).split(';')[0] },
    })
  )) as Response;
  expect(response.headers.get('X-Notice')).toBe('hello');
  const field = response.headers.get('Set-Cookie')!;
  expect(field).toContain('HttpOnly');
  expect((await old.getSession(field)).has('user')).toBe(false);
  const b = await storage.getSession(field);
  expect(b.get('user')).toBe('kim');
  expect(b.has('notice')).toBe(false);
  const expired = await storage.destroySession(b, { maxAge: 100 });
  expect(expired).toContain('Path=/app');
  expect(expired).toContain('Max-Age=0');
  expect(expired).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  expect((await storage.getSession(expired)).has('user')).toBe(false);
});

it('bounds the final UTF-8 Set-Cookie header, including attributes', async () => {
  const storage = createCookieSessionStorage({ cookie: { secrets: ['key'] } });
  const session = await storage.getSession();
  session.set('text', '가🍪');
  const base = await storage.commitSession(session);
  const path = '/'.repeat(4096 - base.length + 1);
  expect(await storage.commitSession(session, { path })).toHaveLength(4096);
  await expect(
    storage.commitSession(session, { path: path + 'x' })
  ).rejects.toThrow(/4096/);
  session.set('text', '가'.repeat(1500));
  await expect(storage.commitSession(session)).rejects.toThrow(/4096/);
});

it('stores large payloads server-side, isolates uncommitted edits, and consumes flash once in memory sessions', async () => {
  const cookie = createCookie('__Host-msid', {
    secure: true,
    httpOnly: true,
    secrets: ['s1'],
  });
  const storage = createMemorySessionStorage({ cookie });
  const a = await storage.getSession();
  expect(a.id).toBe('');
  const large = 'x'.repeat(8000);
  a.set('blob', large);
  a.set('nested', { count: 1 });
  a.flash('notice', 'welcome');
  a.flash('__proto__', false);
  a.set('constructor', 7);

  const field = await storage.commitSession(a);
  expect(field).toContain('HttpOnly');
  expect(field).toContain('Secure');
  expect(field.length).toBeLessThan(300);
  const pair = field.split(';')[0];

  // Uncommitted edits on one request must not leak to another request.
  const reader1 = await storage.getSession(pair);
  expect(reader1.id).toBeTruthy();
  expect(reader1.get('blob')).toBe(large);
  expect(reader1.get('notice')).toBe('welcome');
  expect(reader1.get('__proto__')).toBe(false);
  expect(reader1.get('constructor')).toBe(7);
  (reader1.get('nested') as { count: number }).count = 999;
  reader1.set('blob', 'mutated-uncommitted');

  const reader2 = await storage.getSession(pair);
  expect(reader2.id).toBe(reader1.id);
  expect(reader2.get('blob')).toBe(large);
  expect(reader2.get('nested')).toEqual({ count: 1 });
  expect(reader2.get('notice')).toBe('welcome');

  // Re-committing after reading flash persists its consumption.
  const field2 = await storage.commitSession(reader2);
  const reader3 = await storage.getSession(field2.split(';')[0]);
  expect(reader3.id).toBe(reader2.id);
  expect(reader3.has('notice')).toBe(false);
  expect(reader3.get('blob')).toBe(large);

  // Destroying removes the server-side entry immediately and expires the cookie.
  const expired = await storage.destroySession(reader3);
  expect(expired).toContain('Max-Age=0');
  expect(expired).toContain('Expires=Thu, 01 Jan 1970 00:00:00 GMT');
  const afterDestroy = await storage.getSession(pair);
  expect(afterDestroy.id).toBe('');
  expect(afterDestroy.has('blob')).toBe(false);
});

it('prevents session fixation by rejecting unknown or tampered IDs and supports default cookie options', async () => {
  const cookie = createCookie('msid', { secrets: ['key'] });
  const storage = createMemorySessionStorage({ cookie });
  const attackerHeader = (await cookie.serialize('attacker-fixed-id')).split(
    ';'
  )[0];

  const incoming = await storage.getSession(attackerHeader);
  expect(incoming.id).toBe('');
  incoming.set('user', 'alice');

  const committed = await storage.commitSession(incoming);
  const pair = committed.split(';')[0];
  const assignedId = await cookie.parse(pair);
  expect(typeof assignedId).toBe('string');
  expect(assignedId).not.toBe('attacker-fixed-id');

  // The attacker's forged ID still yields an empty session.
  expect((await storage.getSession(attackerHeader)).has('user')).toBe(false);
  // Default options work with no arguments.
  const defaultStore = createMemorySessionStorage();
  const s = await defaultStore.getSession();
  s.set('k', 'v');
  const h = await defaultStore.commitSession(s);
  expect(h).toContain('__session=');
  expect(h).toContain('HttpOnly');
  expect((await defaultStore.getSession(h.split(';')[0])).get('k')).toBe('v');
});

it('expires memory sessions via maxAge/expires, aligns Set-Cookie overrides, inherits pre-built Cookie TTL, and uses read/commit LRU eviction', async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date('2026-12-13T00:00:00.000Z'));
    const storage = createMemorySessionStorage({
      cookie: { name: 'msid', maxAge: 10 },
      maxEntries: 2,
    });

    const s1 = await storage.getSession();
    s1.set('who', 'one');
    const h1 = (await storage.commitSession(s1)).split(';')[0];

    const s2 = await storage.getSession();
    s2.set('who', 'two');
    const h2 = (await storage.commitSession(s2)).split(';')[0];

    // Reading s1 refreshes its LRU position so s2 becomes the oldest entry.
    const s1Read = await storage.getSession(h1);
    expect(s1Read.get('who')).toBe('one');

    // Adding s3 evicts s2 (least recently used) while keeping s1.
    const s3 = await storage.getSession();
    s3.set('who', 'three');
    const h3 = (await storage.commitSession(s3)).split(';')[0];

    expect((await storage.getSession(h1)).get('who')).toBe('one');
    expect((await storage.getSession(h2)).has('who')).toBe(false);
    expect((await storage.getSession(h3)).get('who')).toBe('three');

    // Advance past default maxAge (10s): entries expire and return empty sessions.
    vi.advanceTimersByTime(10_001);
    expect((await storage.getSession(h1)).has('who')).toBe(false);
    expect((await storage.getSession(h3)).has('who')).toBe(false);

    // Explicit expires override strips default Max-Age from Set-Cookie (RFC 6265).
    const s4 = await storage.getSession();
    s4.set('who', 'four');
    const field4 = await storage.commitSession(s4, {
      expires: new Date(Date.now() + 5_000),
    });
    expect(field4).toContain('Expires=');
    expect(field4).not.toContain('Max-Age=');
    const h4 = field4.split(';')[0];
    vi.advanceTimersByTime(4_000);
    expect((await storage.getSession(h4)).get('who')).toBe('four');
    vi.advanceTimersByTime(1_001);
    expect((await storage.getSession(h4)).has('who')).toBe(false);

    // Explicit { maxAge: undefined } produces a browser session cookie and no server TTL.
    const s5 = await storage.getSession();
    s5.set('who', 'session-scoped');
    const field5 = await storage.commitSession(s5, { maxAge: undefined });
    expect(field5).not.toContain('Max-Age=');
    expect(field5).not.toContain('Expires=');
    vi.advanceTimersByTime(30_000);
    expect((await storage.getSession(field5.split(';')[0])).get('who')).toBe(
      'session-scoped'
    );

    // Pre-built Cookie defaults (maxAge) automatically propagate to server memory TTL.
    const prebuiltCookie = createCookie('__Host-pre', {
      secure: true,
      maxAge: 8,
      secrets: ['k'],
    });
    const prebuiltStore = createMemorySessionStorage({
      cookie: prebuiltCookie,
    });
    const sp = await prebuiltStore.getSession();
    sp.set('ok', true);
    const hp = (await prebuiltStore.commitSession(sp)).split(';')[0];
    vi.advanceTimersByTime(7_000);
    expect((await prebuiltStore.getSession(hp)).get('ok')).toBe(true);
    vi.advanceTimersByTime(1_001);
    expect((await prebuiltStore.getSession(hp)).has('ok')).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});

it('works inside createStaticHandler middleware with real signed key rotation', async () => {
  const oldCookie = createCookie('msid', { path: '/app', secrets: ['old'] });
  const storage = createMemorySessionStorage({
    cookie: { name: 'msid', path: '/app', secrets: ['new', 'old'] },
  });
  const seed = await storage.getSession();
  seed.set('user', 'lee');
  seed.flash('toast', 'hi');
  await storage.commitSession(seed);
  // Simulate a cookie previously signed with the old key carrying the same session ID.
  const oldSignedCookie = (await oldCookie.serialize(seed.id)).split(';')[0];

  const handler = createStaticHandler([
    {
      path: '/app',
      middleware: [
        async ({ request }, next) => {
          const session = await storage.getSession(
            request.headers.get('Cookie')
          );
          const response = await next();
          response.headers.set('X-User', String(session.get('user')));
          response.headers.set('X-Toast', String(session.get('toast')));
          response.headers.append(
            'Set-Cookie',
            await storage.commitSession(session)
          );
          return response;
        },
      ],
      loader: () => new Response('ok'),
    },
  ]);

  const res = (await handler.query(
    new Request('https://example.test/app', {
      headers: { Cookie: oldSignedCookie },
    })
  )) as Response;
  expect(res.headers.get('X-User')).toBe('lee');
  expect(res.headers.get('X-Toast')).toBe('hi');

  const nextCookie = res.headers.get('Set-Cookie')!.split(';')[0];
  // Re-signed with 'new': oldCookie must reject it, storage must accept it.
  expect(await oldCookie.parse(nextCookie)).toBeNull();
  const after = await storage.getSession(nextCookie);
  expect(after.get('user')).toBe('lee');
  expect(after.has('toast')).toBe(false);
});

it('hardens memory sessions: validates maxEntries, sweeps expired before evicting, handles maxAge<=0, non-JSON atomicity, and getRandomValues fallback', async () => {
  expect(() => createMemorySessionStorage({ maxEntries: 0 })).toThrow(
    RangeError
  );
  expect(() => createMemorySessionStorage({ maxEntries: -5 })).toThrow(
    RangeError
  );
  expect(() => createMemorySessionStorage({ maxEntries: 1.5 })).toThrow(
    RangeError
  );
  expect(() => createMemorySessionStorage({ maxEntries: Number.NaN })).toThrow(
    RangeError
  );

  // maxEntries: Infinity is accepted and non-string cookie values yield an empty session.
  const infCookie = createCookie('inf', { secrets: ['k'] });
  const infStore = createMemorySessionStorage({
    cookie: infCookie,
    maxEntries: Infinity,
  });
  const nonStringHeader = (await infCookie.serialize({ not: 'a-id' })).split(
    ';'
  )[0];
  const emptyFromObj = await infStore.getSession(nonStringHeader);
  expect(emptyFromObj.id).toBe('');
  expect(emptyFromObj.has('not')).toBe(false);

  // Fallback ID generation works when crypto.randomUUID is unavailable.
  const desc = Object.getOwnPropertyDescriptor(globalThis.crypto, 'randomUUID');
  Object.defineProperty(globalThis.crypto, 'randomUUID', {
    value: undefined,
    configurable: true,
  });
  try {
    const fb = await infStore.getSession();
    fb.set('fallback', true);
    const fbHeader = (await infStore.commitSession(fb)).split(';')[0];
    expect(fb.id).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect((await infStore.getSession(fbHeader)).get('fallback')).toBe(true);
  } finally {
    if (desc) Object.defineProperty(globalThis.crypto, 'randomUUID', desc);
  }

  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date('2026-12-13T00:00:00.000Z'));
    const store = createMemorySessionStorage({
      cookie: { name: 'msid' },
      maxEntries: 2,
    });

    // Insert long-lived s1 FIRST and short-lived s2 SECOND so s1 is the oldest key.
    const s1 = await store.getSession();
    s1.set('k', 'long');
    const h1 = (await store.commitSession(s1, { maxAge: 60 })).split(';')[0];

    const s2 = await store.getSession();
    s2.set('k', 'short');
    const h2 = (await store.commitSession(s2, { maxAge: 5 })).split(';')[0];

    // After 6s, s2 is expired while s1 is older but still live.
    // Adding s3 must sweep expired s2 first and keep live s1.
    vi.advanceTimersByTime(6_000);
    const s3 = await store.getSession();
    s3.set('k', 'fresh');
    const h3 = (await store.commitSession(s3, { maxAge: 60 })).split(';')[0];

    expect((await store.getSession(h1)).get('k')).toBe('long');
    expect((await store.getSession(h2)).has('k')).toBe(false);
    expect((await store.getSession(h3)).get('k')).toBe('fresh');

    // Invalid serialize option and non-JSON payloads throw BEFORE mutating stored data.
    const loaded = await store.getSession(h1);
    loaded.set('k', 'should-not-persist');
    await expect(
      store.commitSession(loaded, { expires: new Date('invalid') })
    ).rejects.toThrow(TypeError);
    expect((await store.getSession(h1)).get('k')).toBe('long');

    const badJson = await store.getSession(h1);
    badJson.set('big', BigInt(1));
    await expect(store.commitSession(badJson)).rejects.toThrow(TypeError);
    expect((await store.getSession(h1)).get('k')).toBe('long');

    // maxAge <= 0 deletes/never stores the entry.
    const immediate = await store.getSession(h1);
    await store.commitSession(immediate, { maxAge: 0 });
    expect((await store.getSession(h1)).has('k')).toBe(false);

    // Same-request commit then destroy removes the newly created session via updated session.id.
    const transient = await store.getSession();
    transient.set('temp', true);
    const th = (await store.commitSession(transient)).split(';')[0];
    expect(transient.id).toBeTruthy();
    await store.destroySession(transient);
    expect((await store.getSession(th)).has('temp')).toBe(false);
  } finally {
    vi.useRealTimers();
  }
});
