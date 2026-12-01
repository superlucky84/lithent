import { getComponentKey, mountCallback, useRenew } from 'lithent';
import { createPath } from './path';
import {
  appLocation,
  findContext,
  paramsOf,
  resolveTo,
  routerOf,
} from './context';
import type { Location } from './history';
import type {
  NavigateOptions,
  Navigation,
  Router,
  RouterState,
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
const useRouterValue = <T>(
  name: string,
  select: (router: Router) => T,
  same: (a: T, b: T) => boolean = Object.is
): { value: T } => {
  const router = routerOf(name);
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

/** The params of the current location, from every route. */
export const useParams = () =>
  useRouterValue('useParams', r => paramsOf(r.state), sameParams);

/** The current location, without the basename. */
export const useLocation = () =>
  useRouterValue(
    'useLocation',
    r => appLocation(r, r.state.location),
    (a: Location, b: Location) =>
      a.key === b.key && createPath(a) === createPath(b)
  );

export const useNavigation = () =>
  useRouterValue(
    'useNavigation',
    r => r.state.navigation,
    (a: Navigation, b: Navigation) =>
      a.state === b.state &&
      (a.state === 'idle' || a.location === (b as typeof a).location)
  );

export const useMatches = () =>
  useRouterValue(
    'useMatches',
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

/** The loader data of the route with this id, while it is matched. */
export const useRouteLoaderData = <T = unknown>(id: string) =>
  useRouterValue('useRouteLoaderData', r => r.state.loaderData[id] as T);

type SearchInit =
  | string
  | URLSearchParams
  | Record<string, string>
  | [string, string][];

export const useSearchParams = () => {
  const search = useRouterValue(
    'useSearchParams',
    r => r.state.location.search,
    Object.is
  );
  const router = routerOf('useSearchParams');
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

/**
 * A function that navigates. Relative paths start from the route the
 * component is drawn under, found when the function is called.
 */
export const useNavigate = () => {
  const router = routerOf('useNavigate');
  const key = getComponentKey();
  return (to: To | number, options?: NavigateOptions) =>
    typeof to === 'number'
      ? router.navigate(to)
      : router.navigate(
          resolveTo(router, key ? findContext(key) : undefined, to),
          options
        );
};
