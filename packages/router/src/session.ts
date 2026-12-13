import { createCookie, getCookieDefaults } from './cookie';
import type { Cookie, CookieOptions, CookieSerializeOptions } from './cookie';

type Values = Record<string, unknown>;
type SessionPayload = { values: Values; flashes: Values };

const isRecord = (value: unknown): value is Values =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const normalizePayload = (payload: unknown): SessionPayload =>
  isRecord(payload) && isRecord(payload.values) && isRecord(payload.flashes)
    ? { values: payload.values, flashes: payload.flashes }
    : { values: {}, flashes: {} };

const clonePayload = (payload: SessionPayload): SessionPayload =>
  normalizePayload(JSON.parse(JSON.stringify(payload)));

const sessionIds = new WeakMap<Session, string>();

const createSession = (payload: unknown, initialId = '') => {
  const data = normalizePayload(payload);
  const values = new Map<string, unknown>(Object.entries(data.values));
  const flashes = new Map<string, unknown>(Object.entries(data.flashes));
  const session = {
    get id() {
      return sessionIds.get(session) ?? initialId;
    },
    /** Snapshot for commit. Reading this does not consume flashes. */
    get data(): SessionPayload {
      return {
        values: Object.fromEntries(values),
        flashes: Object.fromEntries(flashes),
      };
    },
    has(key: string) {
      return flashes.has(key) || values.has(key);
    },
    get(key: string) {
      if (!flashes.has(key)) return values.get(key);
      const value = flashes.get(key);
      flashes.delete(key);
      return value;
    },
    set(key: string, value: unknown) {
      values.set(key, value);
    },
    flash(key: string, value: unknown) {
      flashes.set(key, value);
    },
    unset(key: string) {
      values.delete(key);
      flashes.delete(key);
    },
  };
  return session;
};

export type Session = ReturnType<typeof createSession>;

export type SessionStorage = {
  getSession(header?: string | null): Promise<Session>;
  commitSession(
    session: Session,
    options?: CookieSerializeOptions
  ): Promise<string>;
  destroySession(
    session: Session,
    options?: CookieSerializeOptions
  ): Promise<string>;
};

export type CookieSessionStorage = SessionStorage;

export type MemorySessionStorageOptions = {
  cookie?: Cookie | (CookieOptions & { name?: string });
  /** Maximum number of active sessions kept in memory. Defaults to 1000. */
  maxEntries?: number;
};

const resolveCookie = (
  config?: Cookie | (CookieOptions & { name?: string })
) => {
  if (config && 'parse' in config) {
    const defaults = getCookieDefaults(config);
    return {
      cookie: config,
      defaultMaxAge: defaults?.maxAge,
      defaultExpires: defaults?.expires,
    };
  }
  const options = config ?? {};
  return {
    cookie: createCookie(options.name ?? '__session', {
      httpOnly: true,
      ...options,
    }),
    defaultMaxAge: options.maxAge,
    defaultExpires: options.expires,
  };
};

const generateSessionId = () => {
  const cryptoApi = globalThis.crypto;
  if (typeof cryptoApi?.randomUUID === 'function') {
    return cryptoApi.randomUUID();
  }
  const bytes = new Uint8Array(16);
  cryptoApi.getRandomValues(bytes);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary)
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
};

/** Request-local JSON session. Sign with secrets to authenticate the contents.
 * Commit again after reading a flash to persist its removal in the browser. */
export const createCookieSessionStorage = ({
  cookie: config,
}: {
  cookie: Cookie | (CookieOptions & { name?: string });
}): CookieSessionStorage => {
  const { cookie } = resolveCookie(config);
  const serialize = async (
    value: unknown,
    options?: CookieSerializeOptions
  ) => {
    const field = await cookie.serialize(value, options);
    if (new TextEncoder().encode(field).length > 4096) {
      throw new RangeError('Session Set-Cookie exceeds 4096 bytes');
    }
    return field;
  };
  return {
    async getSession(header = null) {
      return createSession(await cookie.parse(header));
    },
    commitSession(session, options) {
      return serialize(session.data, options);
    },
    destroySession(_session, options) {
      return serialize(null, { ...options, maxAge: 0, expires: new Date(0) });
    },
  };
};

type MemoryEntry = {
  data: SessionPayload;
  expiresAt: number | null;
};

/** Server-side in-memory session storage for single-process, dev, or test use.
 * Only the session ID is stored in the cookie; session data lives in memory. */
export const createMemorySessionStorage = (
  options: MemorySessionStorageOptions = {}
): SessionStorage => {
  const maxEntries = options.maxEntries ?? 1000;
  if (
    maxEntries !== Infinity &&
    (!Number.isSafeInteger(maxEntries) || maxEntries <= 0)
  ) {
    throw new RangeError('Invalid maxEntries');
  }
  const { cookie, defaultMaxAge, defaultExpires } = resolveCookie(
    options.cookie
  );
  const store = new Map<string, MemoryEntry>();

  const sweep = (now: number) => {
    for (const [id, entry] of store) {
      if (entry.expiresAt !== null && entry.expiresAt <= now) {
        store.delete(id);
      }
    }
  };

  return {
    async getSession(header = null) {
      const parsed = await cookie.parse(header);
      if (typeof parsed !== 'string' || !parsed) return createSession(null);
      const entry = store.get(parsed);
      if (!entry) return createSession(null);
      if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {
        store.delete(parsed);
        return createSession(null);
      }
      store.delete(parsed);
      store.set(parsed, entry);
      return createSession(clonePayload(entry.data), parsed);
    },
    async commitSession(session, commitOptions) {
      const now = Date.now();
      const hasMaxAge =
        commitOptions !== undefined && 'maxAge' in commitOptions;
      const hasExpires =
        commitOptions !== undefined && 'expires' in commitOptions;
      const serializeOptions =
        hasExpires && !hasMaxAge
          ? { ...commitOptions, maxAge: undefined }
          : hasMaxAge && !hasExpires
            ? { ...commitOptions, expires: undefined }
            : commitOptions;
      const effectiveMaxAge = hasMaxAge
        ? commitOptions.maxAge
        : hasExpires
          ? undefined
          : defaultMaxAge;
      const effectiveExpires = hasExpires
        ? commitOptions.expires
        : hasMaxAge
          ? undefined
          : defaultExpires;
      const snapshot = clonePayload(session.data);
      const existingId = session.id;
      let id = existingId && store.has(existingId) ? existingId : '';
      if (!id) {
        do {
          id = generateSessionId();
        } while (store.has(id));
      }
      const field = await cookie.serialize(id, serializeOptions);
      const expiresAt =
        effectiveMaxAge !== undefined
          ? now + effectiveMaxAge * 1000
          : effectiveExpires !== undefined
            ? effectiveExpires.getTime()
            : null;
      sweep(now);
      if (expiresAt !== null && expiresAt <= now) {
        store.delete(id);
        sessionIds.set(session, '');
        return field;
      }
      store.delete(id);
      while (store.size >= maxEntries) {
        const oldest = store.keys().next().value;
        if (oldest === undefined) break;
        store.delete(oldest);
      }
      store.set(id, { data: snapshot, expiresAt });
      sessionIds.set(session, id);
      return field;
    },
    async destroySession(session, destroyOptions) {
      const field = await cookie.serialize(null, {
        ...destroyOptions,
        maxAge: 0,
        expires: new Date(0),
      });
      if (session.id) {
        store.delete(session.id);
        sessionIds.set(session, '');
      }
      return field;
    },
  };
};
