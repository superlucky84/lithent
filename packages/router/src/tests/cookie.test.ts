// @vitest-environment node
import { expect, it } from 'vitest';
import { createCookie } from '../server';

it('round-trips JSON in a Cookie header and merges Set-Cookie attributes', async () => {
  const cookie = createCookie('prefs', {
    path: '/app',
    httpOnly: true,
    sameSite: 'lax',
    secure: true,
  });
  const data = { language: '한국어', special: '🍪 ;=\n' };
  const header = await cookie.serialize(data, { maxAge: 60, path: '/' });
  const [pair, ...attrs] = header.split('; ');
  expect(attrs.sort()).toEqual([
    'HttpOnly',
    'Max-Age=60',
    'Path=/',
    'SameSite=Lax',
    'Secure',
  ]);
  expect(await cookie.parse('xprefs=bad; ' + pair + '; theme=dark')).toEqual(
    data
  );
  expect(await cookie.parse('xprefs=bad')).toBeNull();
  expect(await cookie.parse(null)).toBeNull();
  expect(await cookie.parse('prefs=%%')).toBeNull();
  expect(await cookie.parse(await cookie.serialize(false))).toBe(false);
});

it('authenticates name and value, reads previous keys and signs with the first key', async () => {
  const old = createCookie('sid', { secrets: ['previous'] });
  const current = createCookie('sid', { secrets: ['current', 'previous'] });
  const pair = (await old.serialize('user')).split(';')[0];
  expect(await current.parse(pair)).toBe('user');
  const fresh = await current.serialize('user');
  expect(await old.parse(fresh)).toBeNull();
  expect(await createCookie('sid', { secrets: ['current'] }).parse(fresh)).toBe(
    'user'
  );
  expect(
    await current.parse(await createCookie('sid').serialize('user'))
  ).toBeNull();
  const other = createCookie('other', { secrets: ['previous'] });
  expect(await other.parse(pair.replace('sid=', 'other='))).toBeNull();
  const [body, mac] = pair.split('.');
  const forged = (await old.serialize('admin')).split('.')[0];
  for (const changed of [
    forged + '.' + mac,
    body + '.!',
    pair + '.extra',
    pair.slice(0, -1),
  ]) {
    expect(await current.parse(changed)).toBeNull();
  }
});

it('rejects empty signing keys and unsafe cookie attributes', async () => {
  expect(() => createCookie('bad name')).toThrow();
  expect(() => createCookie('sid', { secrets: [''] })).toThrow();
  expect(() => createCookie('sid', { secrets: [] })).toThrow();
  const cookie = createCookie('sid');
  await expect(
    cookie.serialize('x', { path: '/; HttpOnly' })
  ).rejects.toThrow();
  await expect(
    cookie.serialize('x', { domain: 'a\r\nX: b' })
  ).rejects.toThrow();
  await expect(cookie.serialize('x', { maxAge: NaN })).rejects.toThrow();
});

it('enforces secure prefixes and SameSite=None after merging overrides', async () => {
  const host = createCookie('__Host-id', { secure: true });
  await expect(host.serialize(1, { domain: 'example.test' })).rejects.toThrow(
    /__Host-/
  );
  await expect(host.serialize(1, { path: '/app' })).rejects.toThrow(/__Host-/);
  await expect(host.serialize(1, { secure: false })).rejects.toThrow(/Secure/);
  await expect(host.serialize(1)).resolves.toContain('Path=/');
  const prefixed = createCookie('__Secure-id');
  await expect(prefixed.serialize(1)).rejects.toThrow(/Secure/);
  await expect(prefixed.serialize(1, { secure: true })).resolves.toContain(
    '; Secure'
  );
  const crossSite = createCookie('id', { sameSite: 'none' });
  await expect(crossSite.serialize(1)).rejects.toThrow(/Secure/);
  await expect(crossSite.serialize(1, { secure: true })).resolves.toContain(
    'SameSite=None'
  );
  await expect(
    crossSite.serialize(1, { sameSite: 'strict' })
  ).resolves.toContain('SameSite=Strict');
});

it('rejects non-Date and invalid expiry values consistently', async () => {
  for (const expires of [
    null,
    'tomorrow',
    new Date(NaN),
    { getTime: () => 1, toUTCString: () => '' },
  ]) {
    await expect(
      createCookie('test').serialize(1, { expires: expires as Date })
    ).rejects.toThrow(new TypeError('Invalid cookie expiry'));
  }
});
