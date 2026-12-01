import { mount, mountCallback, updateCallback } from 'lithent';
import { appLocation, routerOf } from './context';
import { uiMatches } from './hooks';
import type { UIMatch } from './hooks';
import type { Location } from './history';
import type { RouterState } from './router';

export type ScrollRestorationProps = {
  /** What positions are remembered by: `location.key` (each history entry) by default. */
  getKey?: (location: Location, matches: UIMatch[]) => string;
  /** The `sessionStorage` key positions are kept under. */
  storageKey?: string;
};

type Positions = Record<string, [number, number]>;

const STORAGE_KEY = 'lithent-router-scroll-positions';

/**
 * Scrolling as React Router's ScrollRestoration does, only when this is
 * rendered (docs/router DC-18, DESIGN §6.4): a new navigation starts at the
 * top, or at the hash's element, or stays with `preventScrollReset`; back
 * and forward return to the saved position. Positions are kept in
 * `sessionStorage`, so a reload restores them too. Draws nothing.
 */
export const ScrollRestoration = /*#__PURE__*/ mount<ScrollRestorationProps>(
  (_renew, props) => {
    const router = routerOf('ScrollRestoration');
    if (typeof window === 'undefined') return () => null;

    const storageKey = props.storageKey || STORAGE_KEY;
    let positions: Positions = {};
    try {
      positions = JSON.parse(sessionStorage.getItem(storageKey) || '{}');
    } catch {
      // No storage (private mode, blocked): positions live in memory.
    }
    const keyOf = (state: RouterState) => {
      const location = appLocation(router, state.location);
      return props.getKey
        ? props.getKey(location, uiMatches(state))
        : location.key;
    };
    const save = (state: RouterState) => {
      positions[keyOf(state)] = [window.scrollX, window.scrollY];
      try {
        sessionStorage.setItem(storageKey, JSON.stringify(positions));
      } catch {
        // Kept in memory.
      }
    };
    const toHash = (hash: string) => {
      const target =
        hash && document.getElementById(decodeURIComponent(hash.slice(1)));
      if (target) target.scrollIntoView();
      return !!target;
    };
    const apply = (state: RouterState, first: boolean) => {
      const saved = positions[keyOf(state)];
      if (saved && (first || state.historyAction === 'POP')) {
        window.scrollTo(saved[0], saved[1]);
      } else if (!toHash(state.location.hash) && !first) {
        if (state.historyAction === 'POP' || !state.preventScrollReset) {
          window.scrollTo(0, 0);
        }
      }
    };

    let shown = router.state;

    mountCallback(() => {
      const before = window.history.scrollRestoration;
      window.history.scrollRestoration = 'manual';
      const onHide = () => save(shown);
      window.addEventListener('pagehide', onHide);
      apply(shown, true);
      // Saved before the new screen replaces the old one. The redraw that
      // draws it reaches this component too (it is inside the route tree).
      const unsubscribe = router.subscribe(state => {
        if (state.location !== shown.location) save(shown);
      });
      return () => {
        unsubscribe();
        window.removeEventListener('pagehide', onHide);
        window.history.scrollRestoration = before;
      };
    });

    // After the commit that drew the new location, before it is painted.
    // This component is redrawn with the routes (it is inside the route tree),
    // but may come before the new page in it: the scroll waits for the rest of
    // the commit, which is synchronous, in a microtask.
    updateCallback(() => () => {
      const { state } = router;
      if (state.location === shown.location) return;
      shown = state;
      if (state.initialized) {
        Promise.resolve().then(() => apply(state, false));
      }
    });

    return () => null;
  }
);
