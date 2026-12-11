import { createHashHistory } from './history';
import { createRouter, hrefFrom } from './router';
import type { BrowserRouterOptions, RouteObject, Router } from './router';

export type HashRouterOptions = BrowserRouterOptions & {
  /** Custom `Window` instance (defaults to global `window`). */
  window?: Window;
};

/**
 * Creates a hash-based router (`#/path`) sharing the full `createRouter` data
 * engine (DC-39, #163). Tree-shakes to 0B in apps that do not import it.
 */
export const createHashRouter = (
  routes: RouteObject[],
  { window: win, ...options }: HashRouterOptions = {}
): Router => {
  const router = createRouter({
    ...options,
    routes,
    history: createHashHistory(win),
  });
  router.createHref = to =>
    '#' + hrefFrom(router.basename, router.state.location, to);
  return router;
};
