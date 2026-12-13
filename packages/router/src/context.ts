import { componentMap } from 'lithent';
import type { CompKey, MiddleStateWDom, WDom } from 'lithent';
import { parsePath, resolvePath, stripBasename } from './path';
import type { Location } from './history';
import type { Router, RouterState } from './router';
import type { Params, Path, To } from './types';

/**
 * Where a component sits among the routes: the router and the index of the
 * match it was drawn under. Only the router's own components read it (Outlet,
 * Link); the public read functions do not depend on it (RQ-17, DESIGN §6.1).
 */
export type RouteContext = {
  router: Router;
  index: number;
  fallback?: { index: number; draw: () => MiddleStateWDom };
};

const stack: RouteContext[] = [];
const byComponent = new WeakMap<CompKey, RouteContext>();
let mounted: Router | null = null;

/**
 * The inline scroll script of a server render, made on the server only: the
 * browser hydrates the same `<script>` element and leaves its text alone.
 */
export const scrollScripts = new WeakMap<
  Router,
  (storageKey: string, key: string | null) => string
>();

export type ScriptPayload = {
  hydration: () => string;
  modules: string[];
  entry?: string;
  nonce?: string;
};

/**
 * Server-only payload for `<Scripts />` and default CSP `nonce` propagation
 * (RQ-33, DC-41). Marked pure so apps without `<Scripts />` tree-shake it to 0B.
 */
export const scriptPayloads = /*#__PURE__*/ new WeakMap<
  Router,
  ScriptPayload
>();

/** Called with a render error a route's error view took (the server sets the status). */
export const renderErrorHandlers = new WeakMap<
  Router,
  (error: unknown) => void
>();

/**
 * The route being drawn right now. A route component and everything it makes
 * at once (a first build, a new route, a server render) is drawn inside its
 * route's render, so this is exact there.
 */
export const currentContext = (): RouteContext | undefined =>
  stack[stack.length - 1];

export const withContext = <T>(context: RouteContext, draw: () => T): T => {
  stack.push(context);
  try {
    return draw();
  } finally {
    stack.pop();
  }
};

export const registerContext = (key: CompKey, context: RouteContext) =>
  byComponent.set(key, context);

/**
 * For a component made later inside one already on screen (`{open && <Outlet />}`):
 * the nearest route above it, by its parent chain, once it has a node.
 */
export const findContext = (key: CompKey): RouteContext | undefined => {
  const entry = componentMap.get(key);
  let node: WDom | undefined = entry ? (entry.vd.value as WDom) : undefined;
  while (node) {
    const found = node.compKey && byComponent.get(node.compKey);
    if (found) return found;
    node = node.getParent ? node.getParent() : undefined;
  }
  return undefined;
};

export const getMountedRouter = () => mounted;
export const setMountedRouter = (router: Router | null) => (mounted = router);

/** The router of the component being set up: the route drawn now, or the mounted one. */
export const routerOf = (name: string): Router => {
  const context = currentContext();
  const router = context ? context.router : mounted;
  if (!router) {
    throw new Error(`${name} needs a RouterProvider above it.`);
  }
  return router;
};

/** The location without the basename, as components see it. */
export const appLocation = (router: Router, location: Location): Location => ({
  ...location,
  pathname: stripBasename(location.pathname, router.basename) || '/',
});

/** The params of the whole location (every match shares one object). */
export const paramsOf = (state: RouterState): Params => {
  const { matches } = state;
  return matches.length ? matches[matches.length - 1].params : {};
};

/**
 * React Router's `relative="route"`: a relative path starts from the route the
 * component is drawn under, and each leading `..` goes up one route.
 */
export const resolveTo = (
  router: Router,
  context: RouteContext | undefined,
  to: To
): Path => {
  const { state } = router;
  const path = typeof to === 'string' ? parsePath(to) : { ...to };
  const last = context ? context.index : state.matches.length - 1;
  const bases = state.matches.slice(0, last + 1).map(m => m.pathnameBase);
  let from = appLocation(router, state.location).pathname;
  if (path.pathname != null) {
    let index = bases.length - 1;
    if (path.pathname.charAt(0) !== '/') {
      const segments = path.pathname.split('/');
      while (segments[0] === '..') {
        segments.shift();
        index -= 1;
      }
      path.pathname = segments.join('/');
    }
    from = index >= 0 ? bases[index] || '/' : '/';
  }
  return resolvePath(path, from);
};

/** Strips hash prefix (`#/`) and router `basename` from an absolute DOM `action`/`formaction` attribute. */
export const stripActionBasename = (action: To, basename: string): To => {
  if (typeof action !== 'string') return action;
  const raw = action.startsWith('#/') ? action.slice(1) : action;
  if (raw.charAt(0) !== '/' || raw.charAt(1) === '/') {
    return action;
  }
  const parsed = parsePath(raw);
  const stripped = stripBasename(parsed.pathname || '/', basename);
  return stripped != null ? { ...parsed, pathname: stripped } : raw;
};

/**
 * Resolves a form/submit action relative to `context`, targeting the current
 * route's `pathnameBase` when `action` is omitted and adding `?index` when a
 * non-GET submission omits `action` inside an index route (DC-35, #149).
 */
export const resolveActionTarget = (
  router: Router,
  context: RouteContext | undefined,
  action: To | undefined,
  method: string
): Path => {
  if (action != null) return resolveTo(router, context, action);
  const loc = appLocation(router, router.state.location);
  const match = context ? router.state.matches[context.index] : undefined;
  const pathname = match ? match.pathnameBase || '/' : loc.pathname;
  const isLeaf = !context || context.index === router.state.matches.length - 1;
  let search = isLeaf || pathname === loc.pathname ? loc.search : '';
  if (
    method.toUpperCase() !== 'GET' &&
    match?.route.index &&
    !new URLSearchParams(search).getAll('index').includes('')
  ) {
    search = search ? `${search}&index` : '?index';
  }
  return { pathname, search, hash: '' };
};
