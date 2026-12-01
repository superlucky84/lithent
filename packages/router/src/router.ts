import * as core from 'lithent';
import { matchRoutes } from './match';
import { createPath, joinPaths, resolvePath, stripBasename } from './path';
import {
  DataWithResponseInit,
  ErrorResponse,
  isRedirectResponse,
  notFound,
  readBody,
} from './errors';
import {
  createBrowserHistory,
  createLocation,
  createMemoryHistory,
} from './history';
import type { Action, History, Location } from './history';
import type { Params, RouteMatch, To } from './types';

export type LoaderFunctionArgs = { params: Params; request: Request };
export type LoaderFunction = (args: LoaderFunctionArgs) => unknown;

/**
 * A component a route draws: anything `mount` or `lmount` made, whatever
 * its props type (`mount<RouteProps<typeof loader>>`).
 */
export type RouteComponent = (props: never, children?: never) => unknown;

/** What a route's `lazy()` resolves to: a route module. */
export type RouteModule = {
  default?: RouteComponent;
  loader?: LoaderFunction;
  ErrorBoundary?: RouteComponent;
  HydrateFallback?: RouteComponent;
  handle?: unknown;
};

export type RouteObject = {
  /** Made from the route's position ("0-1-2") when not given. */
  id?: string;
  path?: string;
  index?: boolean;
  caseSensitive?: boolean;
  children?: RouteObject[];
  Component?: RouteComponent;
  loader?: LoaderFunction;
  /** The route's error view (docs/router DC-11). */
  ErrorBoundary?: RouteComponent;
  /** Drawn while the first location's loaders run, without server data (DC-21). */
  HydrateFallback?: RouteComponent;
  handle?: unknown;
  lazy?: () => Promise<RouteModule>;
};

/** A route as the router keeps it: with an id, and lazy fields filled in. */
export type DataRoute = Omit<RouteObject, 'children'> & {
  id: string;
  children?: DataRoute[];
};

export type DataRouteMatch = RouteMatch<DataRoute>;

export type Navigation =
  | { state: 'idle' }
  | { state: 'loading'; location: Location };

export type RouterState = {
  /** The browser's location, basename included. */
  location: Location;
  matches: DataRouteMatch[];
  /** Route id → loader data. */
  loaderData: Record<string, unknown>;
  /** Route id of the error view to draw → the error. */
  errors: Record<string, unknown> | null;
  navigation: Navigation;
  historyAction: Action;
  /** False while the loaders of the first location are running. */
  initialized: boolean;
  /** The last navigation asked to keep the scroll position. */
  preventScrollReset: boolean;
};

export type HydrationData = {
  loaderData?: Record<string, unknown>;
  errors?: Record<string, unknown> | null;
};

export type NavigateOptions = {
  replace?: boolean;
  state?: unknown;
  preventScrollReset?: boolean;
};

export type Priority = 'auto' | 'sync' | 'deferred';

export type RouterOptions = {
  routes: RouteObject[];
  history: History;
  basename?: string;
  hydrationData?: HydrationData;
  /** How the new screen is drawn on the concurrent core (docs/router DC-9). */
  priority?: Priority;
};

export type Router = {
  readonly state: RouterState;
  readonly basename: string;
  readonly routes: DataRoute[];
  subscribe(listener: (state: RouterState) => void): () => void;
  navigate(to: To | number, options?: NavigateOptions): Promise<void>;
  /** The href for `to`, basename included, relative paths from the current location. */
  createHref(to: To): string;
  /** Resolves once the first location's lazy modules (and loaders, without hydration data) are in. */
  ready(): Promise<void>;
  dispose(): void;
};

const IDLE: Navigation = { state: 'idle' };
const KEEP = {};
const MAX_REDIRECTS = 20;

type Outcome = { value: unknown } | { error: unknown } | { redirect: Response };

const toDataRoutes = (
  routes: RouteObject[],
  parentPath: string[] = [],
  ids = new Set<string>()
): DataRoute[] =>
  routes.map((route, index) => {
    const treePath = [...parentPath, String(index)];
    const id = route.id || treePath.join('-');
    if (ids.has(id)) throw new Error(`Two routes have the id "${id}".`);
    if (route.index && route.children && route.children.length) {
      throw new Error(`The index route "${id}" cannot have children.`);
    }
    ids.add(id);
    return {
      ...route,
      id,
      children: route.children && toDataRoutes(route.children, treePath, ids),
    };
  });

const normalizeBasename = (basename = '/') =>
  '/' + basename.replace(/^\/+|\/+$/g, '');

const lazyLoads = new WeakMap<DataRoute, Promise<void>>();

/** Fills the route in from its module, once; a failed load is tried again next time. */
const loadLazy = (route: DataRoute): Promise<void> | void => {
  const { lazy } = route;
  if (!lazy) return;
  let load = lazyLoads.get(route);
  if (!load) {
    load = lazy().then(({ default: Component, ...module }) => {
      Object.assign(route, module, Component ? { Component } : null);
      route.lazy = undefined;
    });
    load.catch(() => lazyLoads.delete(route));
    lazyLoads.set(route, load);
  }
  return load;
};

const settle = async (run: () => unknown): Promise<Outcome> => {
  try {
    const value = await run();
    if (isRedirectResponse(value)) return { redirect: value };
    if (value instanceof Response) return { value: await readBody(value) };
    if (value instanceof DataWithResponseInit) return { value: value.data };
    return { value };
  } catch (error) {
    if (isRedirectResponse(error)) return { redirect: error };
    if (error instanceof Response) {
      return {
        error: new ErrorResponse(
          error.status,
          error.statusText,
          await readBody(error)
        ),
      };
    }
    if (error instanceof DataWithResponseInit) {
      return {
        error: new ErrorResponse(
          error.init.status || 500,
          error.init.statusText || '',
          error.data
        ),
      };
    }
    return { error };
  }
};

/** The nearest match at or above `index` with an error view; the root without one. */
const boundaryIndex = (matches: DataRouteMatch[], index: number) => {
  for (let i = index; i >= 0; i--) {
    if (matches[i].route.ErrorBoundary) return i;
  }
  return 0;
};

const pathOf = ({ pathname, search }: Location) => pathname + search;

/**
 * The router: state, navigation and loaders, without anything drawn. The
 * order of a navigation is React Router's (docs/router DESIGN §5.2).
 */
export const createRouter = ({
  routes,
  history,
  basename: givenBasename,
  hydrationData,
  priority = 'auto',
}: RouterOptions): Router => {
  const basename = normalizeBasename(givenBasename);
  const dataRoutes = toDataRoutes(routes);
  const subscribers = new Set<(state: RouterState) => void>();
  const defer = (core as { deferRender?: (fn: () => void) => void })
    .deferRender;
  let controller: AbortController | null = null;

  const match = (location: Location) =>
    matchRoutes(dataRoutes, location, basename);

  /** React Router's stand-in when nothing matches: a 404 on the root route. */
  const notFoundState = (location: Location) => {
    const route = dataRoutes.find(
      r => r.index || !r.path || r.path === '/'
    ) || { id: '__root__' };
    return {
      matches: [{ params: {}, pathname: '', pathnameBase: '', route }],
      loaderData: {},
      errors: { [route.id]: notFound(location.pathname) },
    };
  };

  const appPathname = (location: Location) =>
    stripBasename(location.pathname, basename) || '/';

  const withBasename = (path: ReturnType<typeof resolvePath>) => ({
    ...path,
    pathname:
      basename === '/'
        ? path.pathname
        : path.pathname === '/'
          ? basename
          : joinPaths([basename, path.pathname]),
  });

  const emit = (next: Partial<RouterState>, final: boolean) => {
    state = { ...state, ...next };
    const snapshot = state;
    const notify = () => subscribers.forEach(listener => listener(snapshot));
    const deferred = priority === 'deferred' || (final && priority === 'auto');
    defer && deferred ? defer(notify) : notify();
  };

  const startNavigation = async (
    location: Location,
    action: Action,
    options: NavigateOptions & { redirects?: number } = {}
  ): Promise<void> => {
    controller && controller.abort();
    const own = (controller = new AbortController());
    const matches = match(location);

    const commit = (next: Partial<RouterState>) => {
      if (action === 'PUSH') history.push(location);
      else if (action === 'REPLACE') history.replace(location);
      controller = null;
      emit(
        {
          location,
          historyAction: action,
          navigation: IDLE,
          initialized: true,
          preventScrollReset: !!options.preventScrollReset,
          ...next,
        },
        true
      );
    };

    if (!matches) return commit(notFoundState(location));

    const previous = state;
    if (
      previous.initialized &&
      pathOf(previous.location) === pathOf(location) &&
      previous.location.hash !== location.hash
    ) {
      return commit({
        matches,
        loaderData: previous.loaderData,
        errors: previous.errors,
      });
    }

    emit({ navigation: { state: 'loading', location } }, false);

    const request = new Request(history.origin + createPath(location), {
      signal: own.signal,
    });
    const searchChanged = previous.location.search !== location.search;
    const sameUrl =
      previous.initialized && pathOf(previous.location) === pathOf(location);

    const outcomes = await Promise.all(
      matches.map((m, i) => {
        const before = previous.matches[i];
        const rerun =
          !previous.initialized ||
          !before ||
          before.route.id !== m.route.id ||
          before.pathname !== m.pathname ||
          searchChanged ||
          sameUrl;
        return settle(async () => {
          await loadLazy(m.route);
          const { loader } = m.route;
          return loader && rerun ? loader({ params: m.params, request }) : KEEP;
        });
      })
    );

    if (own.signal.aborted) return;

    for (const outcome of outcomes) {
      if ('redirect' in outcome) {
        const redirects = (options.redirects || 0) + 1;
        const target = outcome.redirect.headers.get('Location') as string;
        if (redirects > MAX_REDIRECTS) {
          return commit({
            matches,
            loaderData: previous.loaderData,
            errors: {
              [matches[boundaryIndex(matches, 0)].route.id]: new Error(
                `More than ${MAX_REDIRECTS} redirects in a row, the last to "${target}".`
              ),
            },
          });
        }
        const url = new URL(target, history.origin + createPath(location));
        if (url.origin !== history.origin) {
          if (typeof window !== 'undefined') window.location.replace(url.href);
          return;
        }
        controller = null;
        // The location that redirected was never shown: a push stays a push
        // (as in React Router), so the page before it stays in the history.
        return startNavigation(
          createLocation(url.pathname + url.search + url.hash),
          action === 'PUSH' ? 'PUSH' : 'REPLACE',
          { redirects }
        );
      }
    }

    const loaderData: Record<string, unknown> = {};
    const errors: Record<string, unknown> = {};
    let failed = false;
    outcomes.forEach((outcome, i) => {
      const { id } = matches[i].route;
      if ('error' in outcome) {
        const boundary = matches[boundaryIndex(matches, i)].route.id;
        if (!(boundary in errors)) errors[boundary] = outcome.error;
        failed = true;
      } else if ('value' in outcome) {
        if (outcome.value !== KEEP) loaderData[id] = outcome.value;
        else if (id in previous.loaderData) {
          loaderData[id] = previous.loaderData[id];
        }
      }
    });

    commit({ matches, loaderData, errors: failed ? errors : null });
  };

  const initialLocation = history.location;
  const initialMatches = match(initialLocation);
  const needsLoad =
    !hydrationData &&
    !!initialMatches &&
    initialMatches.some(m => m.route.loader || m.route.lazy);

  let state: RouterState = {
    location: initialLocation,
    historyAction: 'POP',
    navigation: IDLE,
    preventScrollReset: false,
    initialized: !needsLoad,
    ...(initialMatches
      ? {
          matches: initialMatches,
          loaderData: (hydrationData && hydrationData.loaderData) || {},
          errors: (hydrationData && hydrationData.errors) || null,
        }
      : notFoundState(initialLocation)),
  };

  const ready = needsLoad
    ? startNavigation(initialLocation, 'POP')
    : Promise.all((initialMatches || []).map(m => loadLazy(m.route))).then(
        () => undefined
      );
  // A failed lazy load is the navigation's error, not an unhandled rejection.
  ready.catch(() => {});

  const unlisten = history.listen(location => startNavigation(location, 'POP'));

  return {
    get state() {
      return state;
    },
    basename,
    routes: dataRoutes,
    subscribe(listener) {
      subscribers.add(listener);
      return () => subscribers.delete(listener);
    },
    navigate(to, options = {}) {
      if (typeof to === 'number') {
        history.go(to);
        return Promise.resolve();
      }
      const path = withBasename(resolvePath(to, appPathname(state.location)));
      const location = createLocation(path, options.state);
      const replace =
        options.replace == null
          ? createPath(path) === createPath(state.location)
          : options.replace;
      return startNavigation(location, replace ? 'REPLACE' : 'PUSH', options);
    },
    createHref: to =>
      createPath(withBasename(resolvePath(to, appPathname(state.location)))),
    ready: () => ready,
    dispose() {
      unlisten();
      controller && controller.abort();
      subscribers.clear();
    },
  };
};

export type BrowserRouterOptions = Omit<RouterOptions, 'routes' | 'history'>;

export const createBrowserRouter = (
  routes: RouteObject[],
  options: BrowserRouterOptions = {}
) => createRouter({ ...options, routes, history: createBrowserHistory() });

export type MemoryRouterOptions = BrowserRouterOptions & {
  initialEntries?: To[];
  initialIndex?: number;
};

export const createMemoryRouter = (
  routes: RouteObject[],
  { initialEntries, initialIndex, ...options }: MemoryRouterOptions = {}
) =>
  createRouter({
    ...options,
    routes,
    history: createMemoryHistory({ initialEntries, initialIndex }),
  });
