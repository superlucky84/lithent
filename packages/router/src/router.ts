import * as core from 'lithent';
import { matchRoutes } from './match';
import { createPath, resolvePath, stripBasename } from './path';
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
import type { LinksFunction, MetaFunction } from './head';
import {
  markServerErrors,
  reportFailure,
  reportForeign,
  reportNavigation,
  routeName,
} from './report';
import { RouterContextProvider } from './route-context';
import type { Params, Path, RouteMatch, To } from './types';

export type StandardSchemaResult<T> =
  | { readonly value: T; readonly issues?: undefined }
  | { readonly issues: readonly { readonly message: string }[] };

/** Standard Schema v1 duck-type (Zod, Valibot, ArkType, …) — zero runtime deps. */
export type StandardSchema<T = unknown> = {
  readonly '~standard': {
    readonly validate: (
      value: unknown
    ) => StandardSchemaResult<T> | PromiseLike<StandardSchemaResult<T>>;
  };
};

export type SearchValidator<T = unknown> =
  | ((search: Record<string, unknown>) => T | PromiseLike<T>)
  | StandardSchema<T>;

export type SearchData<V> = V extends (
  search: Record<string, unknown>
) => infer T
  ? Awaited<T>
  : V extends StandardSchema<infer T>
    ? T
    : unknown;

export type PreloadStrategy = 'none' | 'intent' | 'render';

export type InvalidateOptions = {
  /** Re-run matched loaders immediately after clearing cache (default `true`). */
  revalidate?: boolean;
};

export type LoaderData<L> =
  L extends LoaderFunction<never>
    ? Exclude<Awaited<ReturnType<L>>, Response> extends infer D
      ? D extends DataWithResponseInit<infer T>
        ? T
        : D
      : never
    : unknown;

export type LoaderFunctionArgs<S = unknown> = {
  params: Params;
  request: Request;
  search?: SearchData<S>;
  context: RouterContextProvider;
};
export type LoaderFunction<S = unknown> = (
  args: LoaderFunctionArgs<S>
) => unknown;

export type ClientLoaderFunctionArgs<L = unknown, S = unknown> = {
  params: Params;
  request: Request;
  serverLoader: () => Promise<LoaderData<L>>;
  search?: SearchData<S>;
  context: RouterContextProvider;
};

export type ClientLoaderFunction<L = unknown, S = unknown> = ((
  args: ClientLoaderFunctionArgs<L, S>
) => unknown) & {
  /** Also run this clientLoader during initial hydration after SSR (DC-31). */
  hydrate?: boolean;
};

export type FormMethod =
  | 'get'
  | 'post'
  | 'put'
  | 'patch'
  | 'delete'
  | 'GET'
  | 'POST'
  | 'PUT'
  | 'PATCH'
  | 'DELETE';

export type FormEncType =
  | 'application/x-www-form-urlencoded'
  | 'multipart/form-data'
  | 'text/plain';

export type ActionFunctionArgs = {
  params: Params;
  request: Request;
  context: RouterContextProvider;
};
export type ActionFunction = (args: ActionFunctionArgs) => unknown;

export type ActionData<A> = A extends ActionFunction
  ? Exclude<Awaited<ReturnType<A>>, Response> extends infer D
    ? D extends DataWithResponseInit<infer T>
      ? T
      : D
    : never
  : unknown;

export type ClientActionFunctionArgs<A = unknown> = {
  params: Params;
  request: Request;
  serverAction: () => Promise<ActionData<A>>;
  context: RouterContextProvider;
};

export type ClientActionFunction<A = unknown> = (
  args: ClientActionFunctionArgs<A>
) => unknown;

export type MiddlewareFunctionArgs = {
  request: Request;
  params: Params;
  context: RouterContextProvider;
};

export type MiddlewareFunction = (
  args: MiddlewareFunctionArgs,
  next: () => Promise<Response>
) => Response | void | Promise<Response | void>;

export type ClientMiddlewareFunctionArgs = {
  request: Request;
  params: Params;
  context: RouterContextProvider;
};

export type ClientMiddlewareFunction = (
  args: ClientMiddlewareFunctionArgs,
  next: () => Promise<void>
) => Response | void | Promise<Response | void>;

export type SubmitTarget =
  | HTMLFormElement
  | HTMLButtonElement
  | HTMLInputElement
  | FormData
  | URLSearchParams
  | Record<string, string | string[]>
  | null;

export type SubmitOptions = {
  method?: FormMethod;
  action?: To;
  encType?: FormEncType;
  replace?: boolean;
  preventScrollReset?: boolean;
  /** Wrap DOM commit in `document.startViewTransition` when supported (DC-39, #163). */
  viewTransition?: boolean;
  /** Specific submitter button/input (used by `<Form>` from `SubmitEvent.submitter`). */
  submitter?: HTMLElement | null;
};

export type ShouldRevalidateFunctionArgs = {
  currentUrl: URL;
  nextUrl: URL;
  currentParams: Params;
  nextParams: Params;
  formMethod?: Uppercase<FormMethod>;
  formAction?: string;
  formEncType?: FormEncType;
  formData?: FormData;
  actionResult?: unknown;
  actionStatus?: number;
  defaultShouldRevalidate: boolean;
};

export type ShouldRevalidateFunction = (
  args: ShouldRevalidateFunctionArgs
) => boolean;

/** Internal action/fetcher metadata forwarded to `shouldRevalidate` (DC-38, #162). */
export type RevalidationInfo = Partial<NavigationSubmission> & {
  actionResult?: unknown;
  actionStatus?: number;
};

/**
 * A component a route draws: anything `mount` or `lmount` made, whatever
 * its props type (`mount<RouteProps<typeof loader>>`).
 */
export type RouteComponent = (props: never, children?: never) => unknown;

/** Document response headers for this route and its nearest rendered ancestor. */
export type HeadersArgs = {
  loaderHeaders: Headers;
  actionHeaders: Headers;
  parentHeaders: Headers;
  errorHeaders: Headers;
};
export type HeadersFunction = (args: HeadersArgs) => HeadersInit;

/** What a route's `lazy()` resolves to: a route module. */
export type RouteModule = {
  default?: RouteComponent;
  loader?: LoaderFunction<never>;
  clientLoader?: ClientLoaderFunction<never, never>;
  /** Set by `@lithent/router/vite` when `serverLoaders: true` strips `loader` from the client bundle. */
  hasServerLoader?: boolean;
  action?: ActionFunction;
  clientAction?: ClientActionFunction<never>;
  /** Set by `@lithent/router/vite` when `serverLoaders: true` strips `action` from the client bundle. */
  hasServerAction?: boolean;
  headers?: HeadersFunction;
  middleware?: MiddlewareFunction[];
  clientMiddleware?: ClientMiddlewareFunction[];
  shouldRevalidate?: ShouldRevalidateFunction;
  validateSearch?: SearchValidator<unknown>;
  staleTime?: number;
  ErrorBoundary?: RouteComponent;
  HydrateFallback?: RouteComponent;
  Layout?: RouteComponent;
  meta?: MetaFunction<never>;
  links?: LinksFunction;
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
  loader?: LoaderFunction<never>;
  /** Runs in the browser on client navigation (and on hydration when `.hydrate = true`, DC-31). */
  clientLoader?: ClientLoaderFunction<never, never>;
  /** Marks a route whose `loader` runs only on the server and is fetched via `?_data=` (DC-31). */
  hasServerLoader?: boolean;
  /** Runs on non-GET form/data submissions (DC-35, #149). */
  action?: ActionFunction;
  /** Runs in the browser on non-GET submissions, with `serverAction()` fallback (DC-35, #149). */
  clientAction?: ClientActionFunction<never>;
  /** Marks a route whose `action` runs only on the server and is called via `?_data=` POST (DC-35, #149). */
  hasServerAction?: boolean;
  headers?: HeadersFunction;
  /** Server-side request middleware chain executed parent -> child (DC-39, #163). */
  middleware?: MiddlewareFunction[];
  /** Browser-side navigation/submission middleware chain executed parent -> child (DC-39, #163). */
  clientMiddleware?: ClientMiddlewareFunction[];
  /** Opts an already-loaded route out of or into loader revalidation (DC-38, #162). */
  shouldRevalidate?: ShouldRevalidateFunction;
  /** Validates and parses URL search params for this route (DC-32, #152). */
  validateSearch?: SearchValidator<unknown>;
  /** Milliseconds to reuse cached loader data for this route (overrides router `staleTime`, DC-32). */
  staleTime?: number;
  /** The route's error view (docs/router DC-11). */
  ErrorBoundary?: RouteComponent;
  /** Initial SPA or clientLoader.hydrate placeholder (DC-48). */
  HydrateFallback?: RouteComponent;
  /**
   * Root route only: the document around its component, error view and
   * fallback, so switching between them keeps `<html>` (React Router's
   * root `Layout`). It gets them as children.
   */
  Layout?: RouteComponent;
  meta?: MetaFunction<never>;
  links?: LinksFunction;
  handle?: unknown;
  lazy?: () => Promise<RouteModule>;
};

/** A route as the router keeps it: with an id, and lazy fields filled in. */
export type DataRoute = Omit<RouteObject, 'children'> & {
  id: string;
  children?: DataRoute[];
};

export type DataRouteMatch = RouteMatch<DataRoute>;

export type NavigationSubmission = {
  formMethod: Uppercase<FormMethod>;
  formAction: string;
  formEncType: FormEncType;
  formData?: FormData;
};

export type Navigation =
  | { state: 'idle' }
  | ({ state: 'loading'; location: Location } & Partial<NavigationSubmission>)
  | ({ state: 'submitting'; location: Location } & NavigationSubmission);

export type RouterState = {
  /** Boundary id → source route id for the current loader errors. */
  errorSources?: Record<string, string>;
  /** The browser's location, basename included. */
  location: Location;
  matches: DataRouteMatch[];
  /** Route id → loader data. */
  loaderData: Record<string, unknown>;
  /** Route id → last non-redirecting action result, or `null` (DC-35, #149). */
  actionData: Record<string, unknown> | null;
  /** Route id → validated search params (DC-32). */
  searchData: Record<string, unknown>;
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
  /** Boundary id → source route id for errors that bubbled during SSR. */
  errorSources?: Record<string, string>;
  loaderData?: Record<string, unknown>;
  actionData?: Record<string, unknown> | null;
  errors?: Record<string, unknown> | null;
};

export type NavigateOptions = {
  replace?: boolean;
  state?: unknown;
  preventScrollReset?: boolean;
  /** Wrap DOM commit in `document.startViewTransition` when supported (DC-39, #163). */
  viewTransition?: boolean;
};

export type Priority = 'auto' | 'sync' | 'deferred';

export type RouterOptions = {
  routes: RouteObject[];
  history: History;
  basename?: string;
  hydrationData?: HydrationData;
  /** How the new screen is drawn on the concurrent core (docs/router DC-9). */
  priority?: Priority;
  /** Custom `fetch` implementation for server loader `?_data=` requests (DC-31). */
  fetch?: typeof globalThis.fetch;
  /** Default milliseconds to reuse cached loader data (default `0`, disabled; DC-32). */
  staleTime?: number;
  /** Default preload strategy for `<Link>` and `<NavLink>` (default `'none'`, DC-32). */
  defaultPreload?: PreloadStrategy;
  /** Milliseconds before `'intent'` preload fires on hover/focus (default `50`, DC-32). */
  preloadDelay?: number;
};

export type Router = {
  readonly state: RouterState;
  readonly basename: string;
  readonly routes: DataRoute[];
  readonly defaultPreload: PreloadStrategy;
  readonly preloadDelay: number;
  subscribe(listener: (state: RouterState) => void): () => void;
  navigate(to: To | number, options?: NavigateOptions): Promise<void>;
  /** The href for `to`, basename included, relative paths from the current location. */
  createHref(to: To): string;
  /** Clears cached loader data (all or for one route) and optionally revalidates (DC-32). */
  invalidate(routeId?: string, options?: InvalidateOptions): Promise<void>;
  /** Preloads lazy chunks (and warms cached loaders when `staleTime > 0`) for `to` (DC-32). */
  preloadRoute(to: To): Promise<void>;
  /** Resolves once the first location's lazy modules (and loaders, without hydration data) are in. */
  ready(): Promise<void>;
  dispose(): void;
};

export const IDLE: Navigation = { state: 'idle' };
export const KEEP = {};
export const MAX_REDIRECTS = 20;

export type Outcome =
  | { value: unknown; status?: number }
  | { error: unknown }
  | { redirect: Response };

export const toDataRoutes = (
  routes: RouteObject[],
  parentPath: string[] = [],
  ids = new Set<string>()
): DataRoute[] =>
  routes.map((route, index) => {
    const treePath = [...parentPath, String(index)];
    const id = route.id || treePath.join('-');
    if (ids.has(id)) throw new Error(`Duplicate route id "${id}"`);
    if (route.index && route.children && route.children.length) {
      throw new Error(`Index route "${id}" has children`);
    }
    ids.add(id);
    return {
      ...route,
      id,
      children: route.children && toDataRoutes(route.children, treePath, ids),
    };
  });

export const normalizeBasename = (basename = '/') =>
  '/' + basename.replace(/^\/+|\/+$/g, '');

const lazyLoads = new WeakMap<DataRoute, Promise<void>>();

/** Fills the route in from its module, once; a failed load is tried again next time. */
export const loadLazy = (route: DataRoute): Promise<void> | void => {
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

const unwrapValue = (value: unknown) =>
  value instanceof Response
    ? readBody(value)
    : value instanceof DataWithResponseInit
      ? value.data
      : value;

export const settle = async (run: () => unknown): Promise<Outcome> => {
  try {
    const value = await run();
    if (isRedirectResponse(value)) return { redirect: value };
    const status =
      value instanceof Response
        ? value.status
        : value instanceof DataWithResponseInit
          ? value.init.status
          : undefined;
    return {
      value: await unwrapValue(value),
      ...(status != null ? { status } : null),
    };
  } catch (error) {
    if (isRedirectResponse(error)) return { redirect: error };
    if (error instanceof Response || error instanceof DataWithResponseInit) {
      const init = error instanceof Response ? error : error.init;
      return {
        error: new ErrorResponse(
          init.status || 500,
          init.statusText,
          await unwrapValue(error)
        ),
      };
    }
    return { error };
  }
};

/** The nearest match at or above `index` with an error view; the root without one. */
export const boundaryIndex = (matches: DataRouteMatch[], index: number) => {
  for (let i = index; i >= 0; i--) {
    if (matches[i].route.ErrorBoundary) return i;
  }
  return 0;
};

export const hasAnyLoader = (r: DataRoute) =>
  !!(r.loader || r.clientLoader || r.hasServerLoader);

/** Whether its `clientLoader` also runs on a page that the server rendered. */
export const hydrates = ({ clientLoader }: DataRoute) =>
  !!clientLoader && !!clientLoader.hydrate;

const boundaryId = (matches: DataRouteMatch[], i: number) =>
  matches[boundaryIndex(matches, i)].route.id;

export const pathOf = ({ pathname, search }: Location) => pathname + search;

/** Routers that started from server data: they draw what the server drew. */
export const serverRendered = new WeakSet<Router>();

/** React Router's stand-in when nothing matches: a 404 on the root route. */
export const notFoundState = (routes: DataRoute[], location: Location) => {
  const route = routes.find(r => r.index || !r.path || r.path === '/') || {
    id: '__root__',
  };
  return {
    matches: [{ params: {}, pathname: '', pathnameBase: '', route }],
    loaderData: {},
    actionData: null,
    searchData: {},
    errors: { [route.id]: notFound(location.pathname) },
  };
};

export const appPathname = (basename: string, location: Location) =>
  stripBasename(location.pathname, basename) || '/';

export const withBasename = (basename: string, path: Path): Path => ({
  ...path,
  pathname:
    basename === '/'
      ? path.pathname
      : path.pathname === '/'
        ? basename
        : basename + path.pathname,
});

/** The href of `to` from `location`: relative paths from it, the basename added. */
export const hrefFrom = (basename: string, location: Location, to: To) =>
  createPath(
    withBasename(basename, resolvePath(to, appPathname(basename, location)))
  );

export const parseRawSearch = (search: string): Record<string, unknown> => {
  const out: Record<string, unknown> = Object.create(null);
  if (!search || search === '?') return out;
  new URLSearchParams(search).forEach((value, key) => {
    out[key] =
      key in out
        ? Array.isArray(out[key])
          ? [...(out[key] as string[]), value]
          : [out[key], value]
        : value;
  });
  return out;
};

const isThenable = (v: unknown): v is PromiseLike<unknown> =>
  !!v && typeof (v as PromiseLike<unknown>).then === 'function';

const unwrapStandard = (res: StandardSchemaResult<unknown>) => {
  if (res?.issues) {
    throw new Error(
      res.issues.map(i => i.message).join('; ') || 'Invalid search params'
    );
  }
  return res.value;
};

export const runSearchValidator = (
  validator: SearchValidator<unknown>,
  raw: Record<string, unknown>
): unknown => {
  if (typeof validator === 'function') return validator(raw);
  const res = validator['~standard'].validate(raw);
  return isThenable(res)
    ? Promise.resolve(res).then(unwrapStandard)
    : unwrapStandard(res);
};

export type ClientMiddlewareResult =
  | { ok: true }
  | { redirect: Response }
  | { error: unknown; index: number };

/**
 * Executes matched routes' `clientMiddleware` chains parent -> child as an
 * onion pipeline around `runTarget` (DC-39, #163). Fast-paths straight to
 * `runTarget` when no matched route defines `clientMiddleware`.
 */
export const runClientMiddleware = async (
  matches: DataRouteMatch[],
  request: Request,
  context: RouterContextProvider,
  runTarget: () => Promise<void>
): Promise<ClientMiddlewareResult> => {
  const queue: {
    fn: ClientMiddlewareFunction;
    match: DataRouteMatch;
    index: number;
  }[] = [];
  matches.forEach((m, index) => {
    if (m.route.clientMiddleware) {
      for (const fn of m.route.clientMiddleware) {
        queue.push({ fn, match: m, index });
      }
    }
  });
  if (!queue.length) {
    await runTarget();
    return { ok: true };
  }

  let ranTarget = false;
  let shortCircuit:
    | { redirect: Response }
    | { error: unknown; index: number }
    | null = null;

  const dispatch = async (pos: number): Promise<void> => {
    if (shortCircuit) return;
    if (pos === queue.length) {
      if (!ranTarget) {
        ranTarget = true;
        await runTarget();
      }
      return;
    }
    const item = queue[pos];
    let calledNext = false;
    const next = async () => {
      if (calledNext) return;
      calledNext = true;
      await dispatch(pos + 1);
    };
    const outcome = await settle(() =>
      item.fn({ request, params: item.match.params, context }, next)
    );
    if (shortCircuit) return;
    if ('redirect' in outcome) {
      shortCircuit = { redirect: outcome.redirect };
      return;
    }
    if ('error' in outcome) {
      shortCircuit = { error: outcome.error, index: item.index };
      return;
    }
    if (!calledNext) {
      await next();
    }
  };

  await dispatch(0);
  return shortCircuit || { ok: true };
};

/** Loader data and errors from the outcomes; data of routes not run again is kept. */
export const collect = (
  matches: DataRouteMatch[],
  outcomes: Outcome[],
  previous: Record<string, unknown>
) => {
  const loaderData: Record<string, unknown> = {};
  let errors: Record<string, unknown> | null = null;
  let sources: Record<string, string> | undefined;
  outcomes.forEach((outcome, i) => {
    const { id } = matches[i].route;
    if ('error' in outcome) {
      const boundary = boundaryId(matches, i);
      errors = errors || {};
      if (!(boundary in errors)) {
        errors[boundary] = outcome.error;
        (sources ??= {})[boundary] = id;
      }
    } else if ('value' in outcome) {
      if (outcome.value !== KEEP) loaderData[id] = outcome.value;
      else if (id in previous) loaderData[id] = previous[id];
    }
  });
  return {
    loaderData,
    errorSources: sources,
    errors: errors as Record<string, unknown> | null,
  };
};

export const redirectOf = (outcomes: Outcome[]) => {
  for (const outcome of outcomes) {
    if ('redirect' in outcome) return outcome.redirect;
  }
  return undefined;
};

/**
 * Where a redirect goes, as a URL: a path starting with `/` is in the app and
 * gets the basename (as in React Router), a relative one starts from `from`.
 */
export const redirectUrl = (
  response: Response,
  basename: string,
  origin: string,
  from: Location
) => {
  const target = response.headers.get('Location') as string;
  const inApp = target.charAt(0) === '/' && target.charAt(1) !== '/';
  return new URL(
    inApp ? createPath(withBasename(basename, resolvePath(target))) : target,
    origin + createPath(from)
  );
};

/** Errors from hydration data back to objects (serializeHydrationData). */
export const revive = (errors: Record<string, unknown>) => {
  const revived: Record<string, unknown> = {};
  for (const id in errors) {
    const e = errors[id] as Record<string, never>;
    const type = e?.__type as string;
    revived[id] =
      type === 'Error'
        ? new Error(e.message)
        : type === 'RouteErrorResponse'
          ? new ErrorResponse(
              e.status,
              e.statusText,
              e.internal ? new Error(e.data) : e.data,
              e.internal
            )
          : e;
  }
  try {
    if (process.env.NODE_ENV === 'development') {
      markServerErrors(revived);
    }
  } catch {
    // No build-time environment.
  }
  return revived;
};

export const DATA_PARAM = '_data';
/** On every answer of the router's server to a data request. */
export const DATA_HEADER = 'X-Lithent-Router-Data';
const CACHE_MAX = 100;

export type ServerDataPayload = {
  __lithentData?: boolean;
  redirect?: { location: string; status: number };
  loaderData?: Record<string, unknown>;
  actionData?: Record<string, unknown> | null;
  errors?: Record<string, unknown> | null;
};

/** Unwraps a local loader/action result when invoked via `serverLoader()` / `serverAction()`. */
export const unwrapLocalLoader = async (run: () => unknown) => {
  const value = await run();
  if (isRedirectResponse(value)) throw value;
  return unwrapValue(value);
};

export const readDataPayload = async (
  res: Response
): Promise<ServerDataPayload> => {
  const text = await res.text();
  let payload: ServerDataPayload | undefined;
  try {
    payload = JSON.parse(text) as ServerDataPayload;
  } catch {
    // non-JSON response
  }
  if (!payload?.__lithentData) {
    try {
      if (process.env.NODE_ENV === 'development') {
        if (!res.headers.has(DATA_HEADER)) reportForeign(res, text);
      }
    } catch {
      // No build-time environment.
    }
    // Text is the answer of a middleware of the app. What something else sent
    // is an `Error`, as in a 404 (docs/ax-dx DC-3).
    throw new ErrorResponse(
      res.status || 500,
      res.statusText,
      res.headers.has(DATA_HEADER) ? text : new Error(text)
    );
  }
  if (payload.redirect) {
    throw new Response(null, {
      status: payload.redirect.status || 302,
      headers: { Location: payload.redirect.location },
    });
  }
  return payload;
};

export type StartNavigationOptions = NavigateOptions & {
  redirects?: number;
  hydrating?: boolean;
  forceRevalidate?: boolean | string;
  explicitInvalidate?: boolean;
  bypassBlocker?: boolean;
  actionData?: Record<string, unknown> | null;
  submission?: NavigationSubmission;
  revalidation?: RevalidationInfo;
};

export type RouterInternals = {
  /** Only available to the optional devtools in development builds. */
  inspect?: {
    cache: ReadonlyMap<string, { readonly at: number }>;
    ttlOf: (route: DataRoute) => number;
    disposed: () => boolean;
  };
  /** history */
  h: History;
  /** fetchOption */
  f?: typeof globalThis.fetch;
  /** match */
  m: (location: Location) => DataRouteMatch[] | null;
  /** resolveTarget */
  r: (to: To) => Path;
  /** beginOp */
  b: () => AbortController;
  /** clearController */
  c: (own: AbortController) => void;
  /** emit */
  e: (next: Partial<RouterState>, final: boolean) => void;
  /** startNavigation */
  s: (
    location: Location,
    action: Action,
    options?: StartNavigationOptions
  ) => Promise<void>;
  /** Optional navigation blocker guard registered lazily by `useBlocker` (DC-38). */
  g?: (
    location: Location,
    action: Action,
    proceed: () => Promise<void>
  ) => boolean;
  /** Optional view-transition state hook registered lazily by `useViewTransitionState` (DC-39). */
  v?: (location: Location | null) => void;
};

export const routerInternals = new WeakMap<Router, RouterInternals>();

/**
 * Coalesces all server loader requests triggered within one microtask of a
 * navigation into a single `GET <url>?_data=id1,id2` fetch (DC-31, #151).
 */
const createServerBatch = (
  targetUrl: string,
  signal: AbortSignal,
  fetchImpl: typeof globalThis.fetch
) => {
  type Waiter = { resolve: (v: unknown) => void; reject: (e: unknown) => void };
  let pending: Map<string, Waiter[]> | null = null;

  const flush = async (batch: Map<string, Waiter[]>) => {
    const rejectAll = (err: unknown) =>
      batch.forEach(list => list.forEach(w => w.reject(err)));
    const url = new URL(targetUrl);
    url.hash = '';
    url.searchParams.set(DATA_PARAM, [...batch.keys()].join(','));
    try {
      const res = await fetchImpl(url.href, {
        signal,
        headers: { Accept: 'application/json' },
      });
      const payload = await readDataPayload(res);
      const errors = payload.errors ? revive(payload.errors) : null;
      const unmatched = errors && Object.keys(errors).find(k => !batch.has(k));
      const fallback = unmatched ? errors[unmatched] : undefined;
      const dataMap = payload.loaderData || {};
      batch.forEach((list, id) =>
        list.forEach(w =>
          errors && id in errors
            ? w.reject(errors[id])
            : !(id in dataMap) && fallback !== undefined
              ? w.reject(fallback)
              : w.resolve(dataMap[id])
        )
      );
    } catch (error) {
      rejectAll(error);
    }
  };

  return (id: string) =>
    new Promise<unknown>((resolve, reject) => {
      if (!pending) {
        const current = (pending = new Map());
        queueMicrotask(() => {
          pending = null;
          flush(current);
        });
      }
      const list = pending.get(id) || [];
      list.push({ resolve, reject });
      pending.set(id, list);
    });
};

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
  fetch: fetchOption,
  staleTime: defaultStaleTime = 0,
  defaultPreload = 'none',
  preloadDelay = 50,
}: RouterOptions): Router => {
  const basename = normalizeBasename(givenBasename);
  const dataRoutes = toDataRoutes(routes);
  const subscribers = new Set<(state: RouterState) => void>();
  const cache = new Map<string, { value: unknown; at: number }>();
  const inFlightPreloads = new Map<
    string,
    { task: Promise<void>; pc: AbortController }
  >();
  const defer = (core as { deferRender?: (fn: () => void) => void })
    .deferRender;
  let controller: AbortController | null = null;
  let disposed = false;
  let cacheGen = 0;
  let navSeq = 0;

  const abortPreloads = () => {
    cacheGen += 1;
    inFlightPreloads.forEach(p => p.pc.abort());
    inFlightPreloads.clear();
  };

  const match = (location: Location) =>
    matchRoutes(dataRoutes, location, basename);

  const resolveTarget = (to: To) =>
    withBasename(
      basename,
      resolvePath(to, appPathname(basename, state.location))
    );

  const ttlOf = (route: DataRoute) => route.staleTime ?? defaultStaleTime;

  const cacheKey = (id: string, pathname: string, search: string) =>
    `${id}\0${pathname}\0${search}`;

  const getCached = (route: DataRoute, pathname: string, search: string) => {
    const ttl = ttlOf(route);
    if (!(ttl > 0)) return undefined;
    const key = cacheKey(route.id, pathname, search);
    const entry = cache.get(key);
    if (entry && Date.now() - entry.at < ttl) {
      cache.delete(key);
      cache.set(key, entry);
      return entry;
    }
    if (entry) cache.delete(key);
    return undefined;
  };

  const setCached = (
    route: DataRoute,
    pathname: string,
    search: string,
    value: unknown
  ) => {
    if (!(ttlOf(route) > 0)) return;
    const key = cacheKey(route.id, pathname, search);
    cache.delete(key);
    if (cache.size >= CACHE_MAX) {
      cache.delete(cache.keys().next().value!);
    }
    cache.set(key, { value, at: Date.now() });
  };

  const data = hydrationData?.loaderData;
  const seedHydration = (matches: DataRouteMatch[], search: string) => {
    if (!data) return;
    for (const m of matches) {
      if (m.route.id in data) {
        setCached(m.route, m.pathname, search, data[m.route.id]);
      }
    }
  };

  const validateMatches = (
    matches: DataRouteMatch[],
    search: string,
    skip?: (i: number) => boolean
  ) => {
    const raw = parseRawSearch(search);
    const searchData: Record<string, unknown> = {};
    const errors = new Map<number, unknown>();
    const pending: Promise<void>[] = [];
    matches.forEach((m, i) => {
      if (skip?.(i) || !m.route.validateSearch) return;
      try {
        const res = runSearchValidator(m.route.validateSearch, raw);
        if (isThenable(res)) {
          pending.push(
            Promise.resolve(res).then(
              v => {
                searchData[m.route.id] = v;
              },
              err => {
                errors.set(i, err);
              }
            )
          );
        } else {
          searchData[m.route.id] = res;
        }
      } catch (error) {
        errors.set(i, error);
      }
    });
    return {
      searchData,
      errors,
      done: pending.length ? Promise.all(pending) : null,
    };
  };

  const assignSearchErrors = (
    matches: DataRouteMatch[],
    errors: Map<number, unknown>,
    base: Record<string, unknown> | null
  ) => {
    if (!errors.size) return base;
    const out = { ...base };
    errors.forEach((error, i) => {
      const boundary = boundaryId(matches, i);
      if (!(boundary in out)) out[boundary] = error;
    });
    return out;
  };

  let vtSeq = 0;
  // One place for both calls: `internals?.v?.(…)` compiles to far more code.
  const showTransition = (location: Location | null) => {
    if (internals && internals.v) internals.v(location);
  };

  const emit = (next: Partial<RouterState>, final: boolean, vt?: boolean) => {
    const errors = state.errors;
    state = { ...state, ...next };
    if (state.errors !== errors) state.errorSources = next.errorSources;
    const snapshot = state;
    const notify = () => subscribers.forEach(listener => listener(snapshot));
    const doc =
      final && vt && typeof document !== 'undefined'
        ? (document as Document & {
            startViewTransition?: (cb: () => Promise<void>) => {
              finished?: Promise<unknown>;
            };
          })
        : null;
    if (doc && typeof doc.startViewTransition === 'function') {
      const seq = ++vtSeq;
      showTransition(snapshot.location);
      const transition = doc.startViewTransition(async () => {
        notify();
        await core.nextTick();
      });
      const done = () => {
        if (vtSeq === seq) showTransition(null);
      };
      Promise.resolve(transition && transition.finished).then(done, done);
      return;
    }
    const deferred = priority === 'deferred' || (final && priority === 'auto');
    defer && deferred ? defer(notify) : notify();
  };

  const executeMatchLoader = (
    m: DataRouteMatch,
    request: Request,
    search: unknown,
    fetchServer: (id: string) => Promise<unknown>,
    hydrating: boolean,
    previousData: Record<string, unknown>,
    context: RouterContextProvider
  ): Promise<Outcome> | Outcome => {
    const { route } = m;
    if (route.clientLoader) {
      const serverLoader = () =>
        hydrating && route.id in previousData
          ? Promise.resolve(previousData[route.id])
          : route.hasServerLoader
            ? fetchServer(route.id)
            : route.loader
              ? unwrapLocalLoader(() =>
                  route.loader!({
                    params: m.params,
                    request,
                    search: search as never,
                    context,
                  })
                )
              : Promise.resolve(undefined);
      return settle(() =>
        route.clientLoader!({
          params: m.params,
          request,
          search: search as never,
          serverLoader: serverLoader as () => Promise<never>,
          context,
        })
      );
    }
    if (route.hasServerLoader) return settle(() => fetchServer(route.id));
    if (route.loader) {
      return settle(() =>
        route.loader!({
          params: m.params,
          request,
          search: search as never,
          context,
        })
      );
    }
    return { value: KEEP };
  };

  const makeFetch = (loc: Location, signal: AbortSignal) => {
    const url = history.origin + createPath(loc);
    return {
      request: new Request(url, { signal }),
      fetchServer: createServerBatch(
        url,
        signal,
        fetchOption || globalThis.fetch
      ),
    };
  };

  const beginOp = () => {
    navSeq += 1;
    controller && controller.abort();
    return (controller = new AbortController());
  };

  let internals: RouterInternals | undefined;

  const startNavigation = async (
    location: Location,
    action: Action,
    options: StartNavigationOptions = {}
  ): Promise<void> => {
    if (
      !options.bypassBlocker &&
      !options.hydrating &&
      !options.forceRevalidate &&
      !options.redirects &&
      internals?.g &&
      internals.g(location, action, () =>
        startNavigation(location, action, { ...options, bypassBlocker: true })
      )
    ) {
      return;
    }

    const own = beginOp();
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
          actionData: options.actionData ?? null,
          ...next,
        },
        true,
        !!options.viewTransition
      );
    };

    if (!matches) return commit(notFoundState(dataRoutes, location));

    const previous = state;
    const hydrating = !!options.hydrating;
    const forceRevalidate = options.forceRevalidate;
    const forceRoute = (id: string) =>
      forceRevalidate === true || forceRevalidate === id;
    const sameUrl =
      !hydrating &&
      previous.initialized &&
      pathOf(previous.location) === pathOf(location);
    // Only the hash: commit without loaders. Dropping the hash is not a hash
    // change, so it runs the loaders like the same URL (React Router's
    // isHashChangeOnly).
    if (sameUrl && location.hash && !forceRevalidate) {
      return commit({
        matches,
        loaderData: previous.loaderData,
        actionData: previous.actionData,
        searchData: previous.searchData,
        errors: previous.errors,
      });
    }

    emit(
      {
        navigation: {
          state: 'loading',
          location,
          ...options.submission,
        },
      },
      false
    );

    const { request, fetchServer } = makeFetch(location, own.signal);
    const searchChanged = previous.location.search !== location.search;

    // Load lazy route modules in parallel first when any matched route is
    // lazy, so `clientLoader`, `hasServerLoader`, `validateSearch`,
    // `shouldRevalidate`, `clientMiddleware` and `staleTime` are visible
    // before batching data requests.
    let lazyOutcomes: Outcome[] | null = null;
    if (matches.some(m => m.route.lazy)) {
      lazyOutcomes = await Promise.all(
        matches.map(m => settle(() => loadLazy(m.route)))
      );
      if (own.signal.aborted) return;
    }

    const validated = validateMatches(
      matches,
      location.search,
      i => !!(lazyOutcomes && 'error' in lazyOutcomes[i])
    );
    if (validated.done) {
      await validated.done;
      if (own.signal.aborted) return;
    }
    const { searchData, errors: searchErrors } = validated;

    // Publish lazy parents only once their validated props and errors are ready.
    if (lazyOutcomes && !state.initialized && state.location === location) {
      emit(
        {
          searchData,
          errors: assignSearchErrors(matches, searchErrors, state.errors),
        },
        false
      );
    }

    const ranFresh: boolean[] = [];
    const navContext = new RouterContextProvider();
    let revalBase: Omit<
      ShouldRevalidateFunctionArgs,
      'defaultShouldRevalidate'
    > | null = null;
    const getRevalBase = () =>
      revalBase ||
      (revalBase = {
        currentUrl: new URL(history.origin + createPath(previous.location)),
        nextUrl: new URL(history.origin + createPath(location)),
        currentParams: Object.assign(
          {},
          ...previous.matches.map(pm => pm.params)
        ),
        nextParams: Object.assign({}, ...matches.map(nm => nm.params)),
        ...(options.revalidation || options.submission),
      });

    // A loader runs again when its route has no data — a new route, the
    // first load, or a loader that failed before (React Router's
    // isNewLoader) — when its pathname changed, the search changed, or the
    // URL is the same. A route with data was in the previous matches at the
    // same depth, so `previous.matches[i]` is that route.
    let outcomes: Outcome[] = [];
    const mwResult = await runClientMiddleware(
      matches,
      request,
      navContext,
      async () => {
        outcomes = await Promise.all(
          matches.map((m, i) => {
            if (lazyOutcomes && 'error' in lazyOutcomes[i])
              return lazyOutcomes[i];
            if (searchErrors.has(i)) {
              return { error: searchErrors.get(i) } as Outcome;
            }
            const { route } = m;
            const hasPrev = route.id in previous.loaderData;
            const defaultShould = hydrating
              ? hydrates(route)
              : forceRevalidate
                ? forceRoute(route.id)
                : !hasPrev ||
                  previous.matches[i]?.pathname !== m.pathname ||
                  searchChanged ||
                  sameUrl;
            let shouldRun = defaultShould;
            if (
              route.shouldRevalidate &&
              hasPrev &&
              !hydrating &&
              !options.explicitInvalidate
            ) {
              try {
                shouldRun = route.shouldRevalidate({
                  ...getRevalBase(),
                  defaultShouldRevalidate: defaultShould,
                });
              } catch (error) {
                return { error } as Outcome;
              }
            }
            if (!shouldRun) {
              // Only the failed route can replay its boundary error.
              if (!hasPrev && previous.errors && hasAnyLoader(route)) {
                const id = boundaryId(matches, i);
                if (
                  id in previous.errors &&
                  (previous.errorSources?.[id] ?? id) === route.id
                )
                  return { error: previous.errors[id] };
              }
              return { value: KEEP } as Outcome;
            }

            if (!sameUrl && !forceRevalidate && !hydrating && defaultShould) {
              const hit = getCached(route, m.pathname, location.search);
              if (hit) return { value: hit.value } as Outcome;
            }

            ranFresh[i] = true;
            return executeMatchLoader(
              m,
              request,
              searchData[route.id],
              fetchServer,
              hydrating,
              previous.loaderData,
              navContext
            );
          })
        );
      }
    );

    if (own.signal.aborted) return;

    // The NODE_ENV checks stay inline here and below: a production build
    // drops them and what they import. Native ESM has no process global.
    try {
      if (process.env.NODE_ENV === 'development') {
        reportNavigation({
          path: pathOf(location),
          matches,
          middleware: mwResult,
          outcomes,
          lazyOutcomes,
          searchErrors,
          ran: ranFresh,
          shown: previous.errors,
          stopped: (options.redirects || 0) >= MAX_REDIRECTS,
        });
      }
    } catch {
      // No build-time environment.
    }

    const redirect =
      'redirect' in mwResult ? mwResult.redirect : redirectOf(outcomes);
    if (redirect) {
      const redirects = (options.redirects || 0) + 1;
      const url = redirectUrl(redirect, basename, history.origin, location);
      if (redirects > MAX_REDIRECTS) {
        return commit({
          matches,
          loaderData: previous.loaderData,
          searchData,
          errors: {
            [matches[0].route.id]: new Error(
              `Too many redirects, the last to "${url.href}".`
            ),
          },
        });
      }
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
        { redirects, viewTransition: options.viewTransition }
      );
    }

    if ('error' in mwResult) {
      return commit({
        matches,
        loaderData: previous.loaderData,
        searchData,
        errors: {
          [boundaryId(matches, mwResult.index)]: mwResult.error,
        },
      });
    }

    outcomes.forEach((outcome, i) => {
      if (ranFresh[i] && 'value' in outcome && outcome.value !== KEEP) {
        setCached(
          matches[i].route,
          matches[i].pathname,
          location.search,
          outcome.value
        );
      }
    });

    commit({
      matches,
      searchData,
      ...(hydrating ? { actionData: previous.actionData } : null),
      ...collect(matches, outcomes, previous.loaderData),
    });
  };

  const initialLocation = history.location;
  const initialMatches = match(initialLocation) || [];
  const initialValidated = validateMatches(
    initialMatches,
    initialLocation.search
  );
  seedHydration(initialMatches, initialLocation.search);

  const shouldHydrate = () =>
    hydrationData && initialMatches.some(m => hydrates(m.route));
  const needsHydrateClient = shouldHydrate();
  const needsLoad =
    !hydrationData &&
    initialMatches.some(
      ({ route }) =>
        hasAnyLoader(route) || route.clientMiddleware?.length || route.lazy
    );

  const initialErrors = hydrationData?.errors
    ? revive(hydrationData.errors)
    : assignSearchErrors(initialMatches, initialValidated.errors, null);

  let state: RouterState = {
    location: initialLocation,
    historyAction: 'POP',
    navigation: IDLE,
    preventScrollReset: false,
    initialized: !needsLoad && !needsHydrateClient,
    ...(initialMatches.length
      ? {
          matches: initialMatches,
          loaderData: data || {},
          actionData: hydrationData?.actionData || null,
          searchData: initialValidated.searchData,
          errors: initialErrors,
          errorSources: hydrationData?.errorSources,
        }
      : notFoundState(dataRoutes, initialLocation)),
  };

  const ready = needsLoad
    ? startNavigation(initialLocation, 'POP', { bypassBlocker: true })
    : needsHydrateClient
      ? startNavigation(initialLocation, 'POP', { hydrating: true })
      : (async () => {
          await Promise.all([
            ...initialMatches.map(m => loadLazy(m.route)),
            initialValidated.done,
          ]);
          if (
            disposed ||
            navSeq > 0 ||
            state.location !== initialLocation ||
            !initialMatches.length
          )
            return;
          const post = validateMatches(
            initialMatches,
            initialLocation.search,
            i =>
              initialMatches[i].route.id in initialValidated.searchData ||
              initialValidated.errors.has(i)
          );
          if (post.done) await post.done;
          if (disposed || navSeq > 0 || state.location !== initialLocation)
            return;
          try {
            if (process.env.NODE_ENV === 'development') {
              // Hydration that runs loaders checks the search again, and reports.
              if (!hydrationData?.errors && !shouldHydrate()) {
                new Map([...initialValidated.errors, ...post.errors]).forEach(
                  (error, i) =>
                    reportFailure(
                      '',
                      `The validateSearch of ${routeName(initialMatches, i)} failed on ${pathOf(initialLocation)}.`,
                      error
                    )
                );
              }
            }
          } catch {
            // No build-time environment.
          }
          if (
            initialValidated.done ||
            Object.keys(post.searchData).length ||
            post.errors.size
          ) {
            emit(
              {
                searchData: {
                  ...initialValidated.searchData,
                  ...post.searchData,
                },
                errorSources: state.errorSources,
                errors: assignSearchErrors(
                  initialMatches,
                  new Map([...initialValidated.errors, ...post.errors]),
                  state.errors
                ),
              },
              true
            );
          }
          seedHydration(initialMatches, initialLocation.search);
          if (shouldHydrate()) {
            emit({ initialized: false }, false);
            await startNavigation(initialLocation, 'POP', { hydrating: true });
          }
        })();
  // A failed lazy load is the navigation's error, not an unhandled rejection.
  ready.catch(() => {});

  const unlisten = history.listen(location => startNavigation(location, 'POP'));

  const router: Router = {
    get state() {
      return state;
    },
    basename,
    routes: dataRoutes,
    defaultPreload,
    preloadDelay,
    subscribe(listener) {
      subscribers.add(listener);
      return () => subscribers.delete(listener);
    },
    navigate(to, options = {}) {
      if (typeof to === 'number') {
        history.go(to);
        return Promise.resolve();
      }
      const path = resolveTarget(to);
      const location = createLocation(path, options.state);
      const replace =
        options.replace == null
          ? createPath(path) === createPath(state.location)
          : options.replace;
      return startNavigation(location, replace ? 'REPLACE' : 'PUSH', options);
    },
    createHref: to => hrefFrom(basename, state.location, to),
    invalidate(routeId, options = {}) {
      abortPreloads();
      if (routeId) {
        const prefix = `${routeId}\0`;
        cache.forEach((_v, k) => {
          if (k.startsWith(prefix)) cache.delete(k);
        });
      } else {
        cache.clear();
      }
      return options.revalidate !== false &&
        (!routeId || state.matches.some(m => m.route.id === routeId))
        ? startNavigation(
            createLocation(state.location, state.location.state),
            'REPLACE',
            {
              preventScrollReset: true,
              forceRevalidate: routeId || true,
              explicitInvalidate: true,
            }
          )
        : Promise.resolve();
    },
    preloadRoute(to) {
      if (disposed) return Promise.resolve();
      const targetLocation = createLocation(resolveTarget(to));
      const matches = match(targetLocation);
      if (!matches) return Promise.resolve();
      const key = pathOf(targetLocation);
      const existing = inFlightPreloads.get(key);
      if (existing) return existing.task;

      const gen = cacheGen;
      const pc = new AbortController();
      const stale = () => disposed || pc.signal.aborted || gen !== cacheGen;

      const task = (async () => {
        await Promise.allSettled(matches.map(m => loadLazy(m.route)));
        if (stale()) return;
        const toWarm = matches.filter(
          m =>
            ttlOf(m.route) > 0 &&
            !getCached(m.route, m.pathname, targetLocation.search) &&
            hasAnyLoader(m.route)
        );
        if (!toWarm.length) return;
        const { request, fetchServer } = makeFetch(targetLocation, pc.signal);
        const validated = validateMatches(toWarm, targetLocation.search);
        if (validated.done) await validated.done;
        if (stale()) return;
        const preloadContext = new RouterContextProvider();
        await Promise.all(
          toWarm.map(async (m, i) => {
            if (validated.errors.has(i)) return;
            const outcome = await executeMatchLoader(
              m,
              request,
              validated.searchData[m.route.id],
              fetchServer,
              false,
              state.loaderData,
              preloadContext
            );
            if (!stale() && 'value' in outcome && outcome.value !== KEEP) {
              setCached(
                m.route,
                m.pathname,
                targetLocation.search,
                outcome.value
              );
            }
          })
        );
      })().finally(() => {
        if (inFlightPreloads.get(key)?.pc === pc) inFlightPreloads.delete(key);
      });
      inFlightPreloads.set(key, { task, pc });
      return task;
    },
    ready: () => ready,
    dispose() {
      disposed = true;
      unlisten();
      controller && controller.abort();
      abortPreloads();
      subscribers.clear();
      cache.clear();
    },
  };
  if (hydrationData) serverRendered.add(router);
  internals = {
    h: history,
    f: fetchOption,
    m: match,
    r: resolveTarget,
    b: beginOp,
    c: own => {
      if (controller === own) controller = null;
    },
    e: emit,
    s: startNavigation,
  };
  // Keep the NODE_ENV check inline so the consumer's production build drops
  // the entire bridge. Native ESM without a bundler has no process global.
  try {
    if (
      process.env.NODE_ENV === 'development' ||
      process.env.NODE_ENV === 'test'
    ) {
      internals.inspect = { cache, ttlOf, disposed: () => disposed };
    }
    if (process.env.NODE_ENV === 'development') {
      for (const id in hydrationData?.errors) {
        reportFailure(`GET ${pathOf(initialLocation)}`, '', initialErrors![id]);
      }
    }
  } catch {
    // No build-time environment. Leave inspection disabled.
  }
  routerInternals.set(router, internals);
  return router;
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
