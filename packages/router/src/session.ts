import { createCookie } from './cookie';
import type { Cookie, CookieOptions, CookieSerializeOptions } from './cookie';

type Values = Record<string, unknown>;

const isRecord = (value: unknown): value is Values =>
  value !== null && typeof value === 'object' && !Array.isArray(value);

const createSession = (payload: unknown) => {
  const data =
    isRecord(payload) && isRecord(payload.values) && isRecord(payload.flashes)
      ? { values: payload.values, flashes: payload.flashes }
      : { values: {}, flashes: {} };
  const values = new Map<string, unknown>(Object.entries(data.values));
  const flashes = new Map<string, unknown>(Object.entries(data.flashes));
  return {
    /** Snapshot for commit. Reading this does not consume flashes. */
    get data() {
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
};

export type Session = ReturnType<typeof createSession>;

export type CookieSessionStorage = {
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

/** Request-local JSON session. Sign with secrets to authenticate the contents.
 * Commit again after reading a flash to persist its removal in the browser. */
export const createCookieSessionStorage = ({
  cookie: config,
}: {
  cookie: Cookie | (CookieOptions & { name?: string });
}): CookieSessionStorage => {
  const cookie =
    'parse' in config
      ? config
      : createCookie(config.name ?? '__session', { httpOnly: true, ...config });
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
