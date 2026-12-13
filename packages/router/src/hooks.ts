import { getComponentKey, mountCallback, useRenew } from 'lithent';
import { submit } from './action';
import { blockerFor } from './blocker';
import type { BlockerFunction, useBlocker } from './blocker';
import { fetcherFor, fetchersFor } from './fetcher';
import type { UseFetcherOptions, useFetcher, useFetchers } from './fetcher';
import { viewTransitionStateFor } from './view-transition';
import type { useViewTransitionState } from './view-transition';
import { createPath } from './path';
import {
  appLocation,
  findContext,
  paramsOf,
  resolveActionTarget,
  resolveTo,
  routerOf,
  stripActionBasename,
} from './context';
import type { Location } from './history';
import type {
  NavigateOptions,
  Navigation,
  Router,
  RouterState,
  SubmitOptions,
  SubmitTarget,
} from './router';
import type { Params, To } from './types';

/** A route match as components see it. */
export type UIMatch = {
  id: string;
  pathname: string;
  params: Params;
  data: unknown;
  handle: unknown;
};

export const uiMatches = (state: RouterState): UIMatch[] =>
  state.matches.map(({ route, pathname, params }) => ({
    id: route.id,
    pathname,
    params,
    data: state.loaderData[route.id],
    handle: route.handle,
  }));

const sameParams = (a: Params, b: Params) => {
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length && keys.every(k => a[k] === b[k])
  );
};

/**
 * A value read from the router state, exact from the first render wherever it
 * is called (RQ-17): it is read in setup, the subscription starts when the
 * component mounts (not at all on the server), catches up on what changed in
 * between, and renews only when the value read changed.
 */
const useRouterValueFor = <T>(
  router: Router,
  select: (router: Router) => T,
  same: (a: T, b: T) => boolean = Object.is
): { value: T } => {
  const renew = useRenew();
  const box = { value: select(router) };
  mountCallback(() => {
    const update = () => {
      const next = select(router);
      if (!same(box.value, next)) {
        box.value = next;
        renew();
      }
    };
    update();
    return router.subscribe(update);
  });
  return box;
};

const paramsFor = (router: Router) =>
  useRouterValueFor(router, r => paramsOf(r.state), sameParams);

const locationFor = (router: Router) =>
  useRouterValueFor(
    router,
    r => appLocation(r, r.state.location),
    (a: Location, b: Location) =>
      a.key === b.key && createPath(a) === createPath(b)
  );

const navigationFor = (router: Router) =>
  useRouterValueFor(
    router,
    r => r.state.navigation,
    (a: Navigation, b: Navigation) =>
      a === b ||
      (a.state === b.state &&
        (a.state === 'idle' ||
          (a.location === (b as typeof a).location &&
            a.formMethod === (b as typeof a).formMethod &&
            a.formAction === (b as typeof a).formAction &&
            a.formData === (b as typeof a).formData)))
  );

export type Revalidator = {
  readonly state: 'idle' | 'loading';
  revalidate(): Promise<void>;
};

const createRevalidator = (router: Router) => {
  const listeners = new Set<() => void>();
  let pending: (() => void) | undefined;
  const notify = () => listeners.forEach(listener => listener());
  const control: Revalidator = {
    get state() {
      return pending ? 'loading' : 'idle';
    },
    async revalidate() {
      const wasIdle = !pending;
      pending?.();
      // A superseding navigation can commit before an aborted loader settles.
      // Observe the live state, since deferred notifications can be stale.
      const finish = () => {
        if (pending !== stop) return;
        stop();
        pending = undefined;
        notify();
      };
      const stop = router.subscribe(() => {
        if (router.state.navigation.state === 'idle') finish();
      });
      pending = stop;
      try {
        if (wasIdle) notify();
        await router.invalidate();
      } finally {
        finish();
      }
    },
  };
  return { control, listeners };
};

let revalidators:
  | WeakMap<Router, ReturnType<typeof createRevalidator>>
  | undefined;

const revalidatorFor = (router: Router): Revalidator => {
  const renew = useRenew();
  if (!revalidators) revalidators = new WeakMap();
  let store = revalidators.get(router);
  if (!store) {
    store = createRevalidator(router);
    revalidators.set(router, store);
  }
  const { control, listeners } = store;
  const initial = control.state;
  mountCallback(() => {
    listeners.add(renew);
    if (initial !== control.state) renew();
    return () => {
      listeners.delete(renew);
    };
  });
  return control;
};

/** Revalidate all matches explicitly, sharing progress across this router's readers. */
export const useRevalidator = () => revalidatorFor(routerOf('useRevalidator'));

/** Subscribe for the mounted lifetime only. The callback decides when to warn. */
export const useBeforeUnload = (
  callback: (event: BeforeUnloadEvent) => void,
  { capture = false }: { capture?: boolean } = {}
) => {
  mountCallback(() => {
    if (typeof window === 'undefined') return;
    // EventTarget deduplicates identical callbacks. Each mount owns its listener.
    const listener = (event: BeforeUnloadEvent) => callback(event);
    window.addEventListener('beforeunload', listener, capture);
    return () => window.removeEventListener('beforeunload', listener, capture);
  });
};

const matchesFor = (router: Router) =>
  useRouterValueFor(
    router,
    r => uiMatches(r.state),
    (a, b) =>
      a.length === b.length &&
      a.every(
        (m, i) =>
          m.id === b[i].id &&
          m.pathname === b[i].pathname &&
          m.data === b[i].data
      )
  );

const routeLoaderDataFor = <T = unknown>(router: Router, id: string) =>
  useRouterValueFor(router, r => r.state.loaderData[id] as T);

const routeSearchFor = <T = unknown>(router: Router, id: string) =>
  useRouterValueFor(router, r => r.state.searchData[id] as T);

const actionDataFor = <T = unknown>(router: Router, id?: string) =>
  useRouterValueFor<T | undefined>(router, r => {
    const ad = r.state.actionData;
    if (!ad) return undefined;
    if (id != null) return ad[id] as T | undefined;
    const keys = Object.keys(ad);
    return (keys.length ? ad[keys[0]] : undefined) as T | undefined;
  });

type SearchInit =
  | string
  | URLSearchParams
  | Record<string, string>
  | [string, string][];

const searchParamsFor = (router: Router) => {
  const search = useRouterValueFor(
    router,
    r => r.state.location.search,
    Object.is
  );
  const params = {
    get value() {
      return new URLSearchParams(search.value);
    },
  };
  const setSearchParams = (
    next: SearchInit | ((previous: URLSearchParams) => SearchInit),
    options?: NavigateOptions
  ) => {
    const init =
      typeof next === 'function'
        ? next(new URLSearchParams(search.value))
        : next;
    const query = new URLSearchParams(init).toString();
    return router.navigate({ search: query ? `?${query}` : '' }, options);
  };
  return [params, setSearchParams] as const;
};

const navigateFor = (router: Router) => {
  const key = getComponentKey();
  return (to: To | number, options?: NavigateOptions) => {
    if (typeof to === 'number') return router.navigate(to);
    const context = key ? findContext(key) : undefined;
    return router.navigate(
      resolveTo(
        router,
        context && context.router === router ? context : undefined,
        to
      ),
      options
    );
  };
};

const submitFor = (router: Router) => {
  const key = getComponentKey();
  return (target: SubmitTarget, options: SubmitOptions = {}) => {
    const found = key ? findContext(key) : undefined;
    const context = found && found.router === router ? found : undefined;
    const el =
      target &&
      typeof target === 'object' &&
      'getAttribute' in target &&
      typeof target.getAttribute === 'function'
        ? (target as HTMLElement & { form?: HTMLFormElement | null })
        : null;
    const submitter = options.submitter || null;
    const method =
      options.method ||
      submitter?.getAttribute('formmethod') ||
      el?.getAttribute('formmethod') ||
      el?.getAttribute('method') ||
      el?.form?.getAttribute('method') ||
      'get';
    const domAction =
      submitter?.getAttribute('formaction') ??
      el?.getAttribute('formaction') ??
      el?.getAttribute('action') ??
      el?.form?.getAttribute('action') ??
      undefined;
    const rawAction =
      options.action ??
      (domAction ? stripActionBasename(domAction, router.basename) : undefined);
    const action = resolveActionTarget(router, context, rawAction, method);
    return submit(router, target, { ...options, action });
  };
};

/** The params of the current location, from every route. */
export const useParams = () => paramsFor(routerOf('useParams'));

/** The current location, without the basename. */
export const useLocation = () => locationFor(routerOf('useLocation'));

export const useNavigation = () => navigationFor(routerOf('useNavigation'));

export const useMatches = () => matchesFor(routerOf('useMatches'));

/** The loader data of the route with this id, while it is matched. */
export const useRouteLoaderData = <T = unknown>(id: string) =>
  routeLoaderDataFor<T>(routerOf('useRouteLoaderData'), id);

/** The validated search params of the route with this id, while it is matched (DC-32, #152). */
export const useRouteSearch = <T = unknown>(id: string) =>
  routeSearchFor<T>(routerOf('useRouteSearch'), id);

/** The result of the last non-redirecting action submission (optionally scoped by `routeId`, DC-35, #149). */
export const useActionData = <T = unknown>(routeId?: string) =>
  actionDataFor<T>(routerOf('useActionData'), routeId);

export const useSearchParams = () =>
  searchParamsFor(routerOf('useSearchParams'));

/**
 * A function that navigates. Relative paths start from the route the
 * component is drawn under, found when the function is called.
 */
export const useNavigate = () => navigateFor(routerOf('useNavigate'));

/**
 * Programmatic form/data submission. Relative `options.action` starts from the
 * route the component is drawn under (DC-35, #149).
 */
export const useSubmit = () => submitFor(routerOf('useSubmit'));

export type BoundRouterHooks = {
  useParams: typeof useParams;
  useLocation: typeof useLocation;
  useNavigation: typeof useNavigation;
  useRevalidator: typeof useRevalidator;
  useMatches: typeof useMatches;
  useRouteLoaderData: typeof useRouteLoaderData;
  useRouteSearch: typeof useRouteSearch;
  useActionData: typeof useActionData;
  useSearchParams: typeof useSearchParams;
  useNavigate: typeof useNavigate;
  useSubmit: typeof useSubmit;
  useFetcher: typeof useFetcher;
  useFetchers: typeof useFetchers;
  useBlocker: typeof useBlocker;
  useViewTransitionState: typeof useViewTransitionState;
};

/**
 * Read functions bound directly to a specific `router` instance (DC-29, #153).
 * Always reads that router regardless of tree position or mounted providers,
 * and tree-shakes out of apps that don't import it.
 */
export const createRouterHooks = (router: Router): BoundRouterHooks => ({
  useParams: () => paramsFor(router),
  useLocation: () => locationFor(router),
  useNavigation: () => navigationFor(router),
  useRevalidator: () => revalidatorFor(router),
  useMatches: () => matchesFor(router),
  useRouteLoaderData: <T = unknown>(id: string) =>
    routeLoaderDataFor<T>(router, id),
  useRouteSearch: <T = unknown>(id: string) => routeSearchFor<T>(router, id),
  useActionData: <T = unknown>(routeId?: string) =>
    actionDataFor<T>(router, routeId),
  useSearchParams: () => searchParamsFor(router),
  useNavigate: () => navigateFor(router),
  useSubmit: () => submitFor(router),
  useFetcher: <T = unknown>(options?: UseFetcherOptions) =>
    fetcherFor<T>(router, options),
  useFetchers: () => fetchersFor(router),
  useBlocker: (shouldBlock: boolean | BlockerFunction) =>
    blockerFor(router, shouldBlock),
  useViewTransitionState: (to: To) => viewTransitionStateFor(router, to),
});
