import {
  getComponentKey,
  mountCallback,
  mountReadyCallback,
  useRenew,
} from 'lithent';
import type { CompKey } from 'lithent';
import {
  appLocation,
  currentContext,
  findContext,
  resolveTo,
  routerOf,
} from './context';
import type { Location } from './history';
import { routerInternals } from './router';
import type { Router } from './router';
import type { To } from './types';

type ViewTransitionStore = {
  location: Location | null;
  listeners: Set<() => void>;
};

// Lazily instantiated on first `useViewTransitionState()` call so apps that
// don't use View Transitions tree-shake this module to 0B (DC-39, #163).
let stores: WeakMap<Router, ViewTransitionStore> | undefined;

const getStore = (router: Router): ViewTransitionStore | null => {
  const internal = routerInternals.get(router);
  if (!internal) return null;
  if (!stores) stores = new WeakMap();
  let store = stores.get(router);
  if (store) return store;

  store = {
    location: null,
    listeners: new Set(),
  };
  const created = store;

  internal.v = loc => {
    created.location = loc;
    created.listeners.forEach(fn => fn());
  };

  const originalDispose = router.dispose;
  router.dispose = () => {
    internal.v = undefined;
    created.location = null;
    created.listeners.clear();
    stores?.delete(router);
    originalDispose();
  };

  stores.set(router, created);
  return created;
};

/**
 * Bound implementation of `useViewTransitionState(to)` shared by the unbound
 * hook and `createRouterHooks(router)` (DC-39, #163).
 */
export const viewTransitionStateFor = (
  router: Router,
  to: To
): { readonly value: boolean } => {
  const renew = useRenew();
  const key = getComponentKey() as CompKey;
  let context = currentContext();
  if (context && context.router !== router) context = undefined;

  const isTransitioningTo = (store: ViewTransitionStore | null): boolean => {
    if (!store || !store.location) return false;
    const target = resolveTo(router, context, to);
    const active = appLocation(router, store.location);
    return active.pathname === target.pathname;
  };

  const box = { value: false };
  let activeStore: ViewTransitionStore | null = null;

  const sync = () => {
    const next = isTransitioningTo(activeStore);
    if (box.value !== next) {
      box.value = next;
      renew();
    }
  };

  if (!context) {
    mountReadyCallback(() => {
      const found = findContext(key);
      if (found && found.router === router) {
        context = found;
        sync();
      }
    });
  }

  mountCallback(() => {
    const store = getStore(router);
    if (!store) return;
    activeStore = store;
    sync();
    store.listeners.add(sync);
    return () => {
      store.listeners.delete(sync);
      activeStore = null;
    };
  });

  return box;
};

/**
 * Returns `{ readonly value: boolean }` indicating whether a View Transition
 * is currently committing a navigation to `to` (DC-39, #163). Tree-shakes to
 * 0B when unused.
 */
export const useViewTransitionState = (to: To): { readonly value: boolean } =>
  viewTransitionStateFor(routerOf('useViewTransitionState'), to);
