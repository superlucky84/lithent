/**
 * Typed context key created by `createContext<T>()` and read/written per
 * request or navigation via `RouterContextProvider` (DC-39, #163).
 */
export type RouterContext<T = unknown> = {
  readonly defaultValue?: T;
};

type InternalRouterContext<T> = RouterContext<T> & {
  readonly _d: boolean;
};

/**
 * Creates a typed context key for passing data between route `middleware` /
 * `clientMiddleware`, `loader`s, and `action`s.
 */
export function createContext<T>(defaultValue?: T): RouterContext<T> {
  return {
    defaultValue,
    _d: arguments.length > 0,
  } as InternalRouterContext<T>;
}

/**
 * Per-request (SSR) / per-navigation (browser) container for typed route
 * middleware context values (DC-39, #163).
 */
export class RouterContextProvider {
  // Declared, not class field: fields emit Babel defineProperty helpers for es2020 target.
  declare private map: Map<RouterContext<unknown>, unknown>;

  constructor() {
    this.map = new Map();
  }

  get<T>(context: RouterContext<T>): T {
    if (this.map.has(context)) {
      return this.map.get(context) as T;
    }
    if ((context as InternalRouterContext<T>)._d) {
      return context.defaultValue as T;
    }
    throw new Error('No value found for context');
  }

  set<T>(context: RouterContext<T>, value: T): void {
    this.map.set(context, value);
  }
}
