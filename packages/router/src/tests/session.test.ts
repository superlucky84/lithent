// @vitest-environment node
import { expect, it } from 'vitest';
import {
  createCookie,
  createCookieSessionStorage,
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
