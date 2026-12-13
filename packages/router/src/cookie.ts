export type CookieSerializeOptions = {
  path?: string;
  domain?: string;
  /** Lifetime in seconds. */
  maxAge?: number;
  expires?: Date;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: 'strict' | 'lax' | 'none';
};

export type CookieOptions = CookieSerializeOptions & {
  /** Sign with the first secret and accept previous secrets during rotation. */
  secrets?: readonly string[];
};

export type Cookie = {
  readonly name: string;
  readonly isSigned: boolean;
  parse(header: string | null): Promise<unknown>;
  serialize(value: unknown, options?: CookieSerializeOptions): Promise<string>;
};

const encode = (bytes: Uint8Array) => {
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
};

const decode = (encoded: string) => {
  const binary = atob(encoded.replace(/-/g, '+').replace(/_/g, '/'));
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  // Reject non-canonical padding bits, including edits to the last MAC digit.
  if (encode(bytes) !== encoded) throw new Error('Invalid cookie encoding');
  return bytes;
};

const attributes = (
  name: string,
  {
    path,
    domain,
    maxAge,
    expires,
    httpOnly,
    secure,
    sameSite,
  }: CookieSerializeOptions
) => {
  const hostOnly = /^__Host-/i.test(name);
  if (
    !secure &&
    (hostOnly || /^__Secure-/i.test(name) || sameSite === 'none')
  ) {
    throw new TypeError('Cookie prefix or SameSite=None requires Secure');
  }
  if (hostOnly && (path !== '/' || domain !== undefined)) {
    throw new TypeError('__Host- cookies require Path=/ and no Domain');
  }
  const fields: string[] = [];
  if (path !== undefined) {
    if (!/^\/[\x20-\x3A\x3C-\x7E]*$/.test(path))
      throw new TypeError('Invalid cookie path');
    fields.push('Path=' + path);
  }
  if (domain !== undefined) {
    if (!/^\.?[a-z0-9-]+(?:\.[a-z0-9-]+)*$/i.test(domain))
      throw new TypeError('Invalid cookie domain');
    fields.push('Domain=' + domain);
  }
  if (maxAge !== undefined) {
    if (!Number.isSafeInteger(maxAge))
      throw new TypeError('Invalid cookie maxAge');
    fields.push('Max-Age=' + maxAge);
  }
  if (expires !== undefined) {
    if (!(expires instanceof Date) || !Number.isFinite(expires.getTime()))
      throw new TypeError('Invalid cookie expiry');
    fields.push('Expires=' + expires.toUTCString());
  }
  if (httpOnly) fields.push('HttpOnly');
  if (secure) fields.push('Secure');
  if (sameSite !== undefined) {
    if (!['lax', 'strict', 'none'].includes(sameSite))
      throw new TypeError('Invalid cookie sameSite');
    fields.push('SameSite=' + sameSite[0].toUpperCase() + sameSite.slice(1));
  }
  return fields;
};

const cookieDefaults = new WeakMap<
  Cookie,
  { maxAge?: number; expires?: Date }
>();

/** Package-internal access to a cookie's default expiry options. */
export const getCookieDefaults = (cookie: Cookie) => cookieDefaults.get(cookie);

/** JSON cookie with optional authentication. Signed values are still readable. */
export const createCookie = (
  name: string,
  options: CookieOptions = {}
): Cookie => {
  if (!/^[!#$%&'*+.^_`|~0-9a-z-]+$/i.test(name))
    throw new TypeError('Invalid cookie name');
  const { secrets, ...defaults } = options;
  if (
    secrets !== undefined &&
    (!Array.isArray(secrets) ||
      !secrets.length ||
      secrets.some(key => typeof key !== 'string' || !key))
  ) {
    throw new TypeError('Expected non-empty cookie secrets');
  }
  const encoder = new TextEncoder();
  const keys = secrets?.map(secret => {
    let key: Promise<CryptoKey> | undefined;
    return () =>
      (key ??= crypto.subtle.importKey(
        'raw',
        encoder.encode(secret),
        { name: 'HMAC', hash: 'SHA-256' },
        false,
        ['sign', 'verify']
      ));
  });
  const prefix = name + '=';
  const cookie: Cookie = {
    name,
    isSigned: !!keys,
    async parse(header) {
      const pair = header
        ?.split(';')
        .map(part => part.trim())
        .find(part => part.startsWith(prefix));
      if (!pair) return null;
      const parts = pair.slice(prefix.length).split('.');
      if (parts.length !== (keys ? 2 : 1)) return null;
      const [payload, signature] = parts;
      if (keys) {
        if (signature.length !== 43) return null;
        let mac: Uint8Array;
        try {
          mac = decode(signature);
        } catch {
          return null;
        }
        const message = encoder.encode(prefix + payload);
        let valid = false;
        for (const key of keys) {
          if (await crypto.subtle.verify('HMAC', await key(), mac, message)) {
            valid = true;
            break;
          }
        }
        if (!valid) return null;
      }
      try {
        return JSON.parse(
          new TextDecoder('utf-8', { fatal: true }).decode(decode(payload))
        );
      } catch {
        return null;
      }
    },
    async serialize(value, overrides) {
      const json = JSON.stringify(value);
      if (json === undefined)
        throw new TypeError('Expected a JSON cookie value');
      let pair = prefix + encode(encoder.encode(json));
      if (keys) {
        const mac = await crypto.subtle.sign(
          'HMAC',
          await keys[0](),
          encoder.encode(pair)
        );
        pair += '.' + encode(new Uint8Array(mac));
      }
      return [
        pair,
        ...attributes(name, {
          path: '/',
          sameSite: 'lax',
          ...defaults,
          ...overrides,
        }),
      ].join('; ');
    },
  };
  cookieDefaults.set(cookie, {
    maxAge: defaults.maxAge,
    expires: defaults.expires,
  });
  return cookie;
};
