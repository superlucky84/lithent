import { createPath, parsePath } from './path';
import type { Path, To } from './types';

export type Action = 'POP' | 'PUSH' | 'REPLACE';

/** A location: a path, the state given to it and a key unique to the entry. */
export type Location = Path & { state: unknown; key: string };

/**
 * What the router needs from a history. Paths here are the full ones the
 * browser shows (with the basename); the router strips it.
 */
export type History = {
  readonly location: Location;
  /** The origin requests are made against. */
  readonly origin: string;
  push(location: Location): void;
  replace(location: Location): void;
  go(delta: number): void;
  /** Called with the new location when the user goes back or forward. */
  listen(listener: (location: Location) => void): () => void;
};

export const createKey = () => Math.random().toString(36).slice(2, 10);

export const createLocation = (
  to: To,
  state: unknown = null,
  key = createKey()
): Location => {
  const {
    pathname = '/',
    search = '',
    hash = '',
  } = typeof to === 'string' ? parsePath(to) : to;
  return { pathname, search, hash, state, key };
};

type BrowserEntryState = { usr: unknown; key: string } | null;

/** The window's history: `pushState`, `replaceState` and `popstate`. */
export const createBrowserHistory = (win: Window = window): History => {
  const read = (): Location => {
    const { pathname, search, hash } = win.location;
    const entry = win.history.state as BrowserEntryState;
    return createLocation(
      { pathname, search, hash },
      entry ? entry.usr : null,
      entry && entry.key ? entry.key : 'default'
    );
  };
  const write = (method: 'pushState' | 'replaceState', location: Location) =>
    win.history[method](
      { usr: location.state, key: location.key },
      '',
      createPath(location)
    );

  return {
    get location() {
      return read();
    },
    origin: win.location.origin,
    push: location => write('pushState', location),
    replace: location => write('replaceState', location),
    go: delta => win.history.go(delta),
    listen(listener) {
      const onPop = () => listener(read());
      win.addEventListener('popstate', onPop);
      return () => win.removeEventListener('popstate', onPop);
    },
  };
};

/** A history kept in memory: tests, and environments without a window. */
export const createMemoryHistory = ({
  initialEntries = ['/'],
  initialIndex,
}: { initialEntries?: To[]; initialIndex?: number } = {}): History => {
  const entries = initialEntries.map((entry, i) =>
    createLocation(entry, null, i ? createKey() : 'default')
  );
  let index = Math.min(
    Math.max(initialIndex == null ? entries.length - 1 : initialIndex, 0),
    entries.length - 1
  );
  const listeners = new Set<(location: Location) => void>();

  return {
    get location() {
      return entries[index];
    },
    origin: 'http://localhost',
    push(location) {
      entries.splice(++index, entries.length, location);
    },
    replace(location) {
      entries[index] = location;
    },
    go(delta) {
      const next = Math.min(Math.max(index + delta, 0), entries.length - 1);
      if (next === index) return;
      index = next;
      listeners.forEach(listener => listener(entries[index]));
    },
    listen(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
};
