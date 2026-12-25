import { createPath } from './path';
import { getComponentKey, mountCallback, useRenew } from 'lithent';
import { appLocation, routerOf } from './context';
import { memoryHistoryIndex } from './history';
import type { Action, Location } from './history';
import { reportLateHook } from './report';
import { routerInternals } from './router';
import type { Router, RouterInternals } from './router';

export type BlockerFunctionArgs = {
  currentLocation: Location;
  nextLocation: Location;
  historyAction: Action;
};

export type BlockerFunction = (args: BlockerFunctionArgs) => boolean;

export type BlockerState = 'unblocked' | 'blocked' | 'proceeding';

export type Blocker = {
  readonly state: BlockerState;
  readonly location: Location | undefined;
  proceed(): void;
  reset(): void;
};

type BlockerEntry = {
  predicate: boolean | BlockerFunction;
  state: BlockerState;
  location: Location | undefined;
  renew: () => void;
};

type PendingTransition = {
  action: Action;
  delta: number;
  run: () => Promise<void>;
};

type BlockerStore = {
  router: Router;
  internal: RouterInternals;
  entries: Set<BlockerEntry>;
  keyToIdx: Map<string, number>;
  committedIdx: number;
  ignorePopCount: number;
  bypassNextPop: boolean;
  pending: PendingTransition | null;
  unsub: () => void;
  disposed: boolean;
};

// Lazily instantiated on first `useBlocker()` call so apps that don't use
// navigation blockers tree-shake this module to 0B (DC-38, #162).
let stores: WeakMap<Router, BlockerStore> | undefined;

/** Called with the location of a blocked navigation (`@lithent/router/recorder`). */
export const blockWatchers = /*#__PURE__*/ new WeakMap<
  Router,
  (location: Location) => void
>();

/** No predicates or controls escape to the inspector. */
export const inspectBlockers = (router: Router) =>
  Array.from(stores?.get(router)?.entries ?? [], ({ state, location }) => ({
    state,
    destination: location && createPath(location),
  }));

const clearBlocked = (store: BlockerStore) => {
  store.pending = null;
  store.entries.forEach(entry => {
    if (entry.state !== 'unblocked' || entry.location !== undefined) {
      entry.state = 'unblocked';
      entry.location = undefined;
      entry.renew();
    }
  });
};

const getStore = (router: Router): BlockerStore | null => {
  const internal = routerInternals.get(router);
  if (!internal) return null;
  if (!stores) stores = new WeakMap();
  let store = stores.get(router);
  if (store) return store;

  const memIdx = memoryHistoryIndex?.get(internal.h);
  const initialIdx = memIdx ? memIdx() : 0;
  const keyToIdx = new Map<string, number>([
    [router.state.location.key, initialIdx],
  ]);

  const created: BlockerStore = {
    router,
    internal,
    entries: new Set(),
    keyToIdx,
    committedIdx: initialIdx,
    ignorePopCount: 0,
    bypassNextPop: false,
    pending: null,
    unsub: () => {},
    disposed: false,
  };

  created.unsub = router.subscribe(next => {
    if (next.navigation.state !== 'idle') return;
    if (memIdx) {
      created.committedIdx = memIdx();
      return;
    }
    if (next.historyAction === 'PUSH') {
      created.committedIdx += 1;
      created.keyToIdx.forEach((idx, key) => {
        if (idx >= created.committedIdx) created.keyToIdx.delete(key);
      });
      created.keyToIdx.set(next.location.key, created.committedIdx);
    } else if (next.historyAction === 'REPLACE') {
      created.keyToIdx.set(next.location.key, created.committedIdx);
    } else if (next.historyAction === 'POP') {
      const known = created.keyToIdx.get(next.location.key);
      if (known != null) {
        created.committedIdx = known;
      } else {
        created.committedIdx -= 1;
        created.keyToIdx.set(next.location.key, created.committedIdx);
      }
    }
  });

  internal.g = (location, action, run) => {
    if (created.disposed) return false;
    if (action === 'POP') {
      if (created.ignorePopCount > 0) {
        created.ignorePopCount -= 1;
        return true;
      }
      if (created.bypassNextPop) {
        created.bypassNextPop = false;
        run().finally(() => clearBlocked(created));
        return true;
      }
    }

    const args: BlockerFunctionArgs = {
      currentLocation: appLocation(router, router.state.location),
      nextLocation: appLocation(router, location),
      historyAction: action,
    };

    const blocking: BlockerEntry[] = [];
    created.entries.forEach(entry => {
      const blocked =
        typeof entry.predicate === 'function'
          ? !!entry.predicate(args)
          : !!entry.predicate;
      if (blocked) blocking.push(entry);
    });

    if (!blocking.length) {
      if (created.pending) clearBlocked(created);
      return false;
    }

    created.entries.forEach(entry => {
      if (!blocking.includes(entry) && entry.state !== 'unblocked') {
        entry.state = 'unblocked';
        entry.location = undefined;
        entry.renew();
      }
    });

    let delta = 0;
    if (action === 'POP') {
      const newIdx = memIdx
        ? memIdx()
        : (created.keyToIdx.get(location.key) ?? created.committedIdx - 1);
      delta = created.committedIdx - newIdx;
      if (delta !== 0) {
        created.ignorePopCount += 1;
        internal.h.go(delta);
      }
    }

    created.pending = { action, delta, run };
    const nextAppLocation = appLocation(router, location);
    blocking.forEach(entry => {
      entry.state = 'blocked';
      entry.location = nextAppLocation;
      entry.renew();
    });
    blockWatchers.get(router)?.(location);
    return true;
  };

  const originalDispose = router.dispose;
  router.dispose = () => {
    created.disposed = true;
    internal.g = undefined;
    created.unsub();
    created.pending = null;
    created.entries.clear();
    stores?.delete(router);
    originalDispose();
  };

  stores.set(router, created);
  return created;
};

/**
 * Bound implementation of `useBlocker(shouldBlock)` shared by the unbound hook
 * and `createRouterHooks(router)` (DC-38, #162).
 */
export const blockerFor = (
  router: Router,
  shouldBlock: boolean | BlockerFunction
): Blocker => {
  try {
    if (process.env.NODE_ENV === 'development') {
      reportLateHook('useBlocker', getComponentKey(), 'it blocks nothing');
    }
  } catch {
    // No build-time environment.
  }
  const renew = useRenew();
  const entry: BlockerEntry = {
    predicate: shouldBlock,
    state: 'unblocked',
    location: undefined,
    renew,
  };
  let activeStore: BlockerStore | null = null;

  mountCallback(() => {
    const store = getStore(router);
    if (!store || store.disposed) return;
    activeStore = store;
    store.entries.add(entry);
    return () => {
      store.entries.delete(entry);
      entry.state = 'unblocked';
      entry.location = undefined;
      let anyBlocked = false;
      store.entries.forEach(e => {
        if (e.state === 'blocked') anyBlocked = true;
      });
      if (!anyBlocked) store.pending = null;
      activeStore = null;
    };
  });

  return {
    get state() {
      return entry.state;
    },
    get location() {
      return entry.location;
    },
    proceed() {
      const store = activeStore;
      if (!store || store.disposed || entry.state !== 'blocked') return;
      const pending = store.pending;
      if (!pending) return;
      store.pending = null;
      store.entries.forEach(e => {
        if (e.state === 'blocked') {
          e.state = 'proceeding';
          e.renew();
        }
      });
      if (pending.action === 'POP' && pending.delta !== 0) {
        store.bypassNextPop = true;
        store.internal.h.go(-pending.delta);
      } else {
        pending.run().finally(() => clearBlocked(store));
      }
    },
    reset() {
      const store = activeStore;
      if (!store || entry.state !== 'blocked') return;
      clearBlocked(store);
    },
  };
};

/**
 * Blocks outgoing navigations (imperative `navigate`, `<Link>`, GET `<Form>`,
 * and browser back/forward `POP`) when `shouldBlock` is true or returns true
 * (DC-38, #162). Tree-shakes to 0B in apps that do not import it.
 */
export const useBlocker = (shouldBlock: boolean | BlockerFunction): Blocker =>
  blockerFor(routerOf('useBlocker'), shouldBlock);
