export { matchRoutes, matchPath } from './match';
export { resolvePath, createPath, parsePath } from './path';
export {
  createRouter,
  createBrowserRouter,
  createMemoryRouter,
} from './router';
export { createBrowserHistory, createMemoryHistory } from './history';
export { redirect, data, isRouteErrorResponse, ErrorResponse } from './errors';
export { RouterProvider, Outlet, Link, NavLink } from './components';
export { ScrollRestoration } from './scroll';
export {
  useParams,
  useLocation,
  useNavigation,
  useMatches,
  useRouteLoaderData,
  useSearchParams,
  useNavigate,
} from './hooks';

export type {
  Params,
  Path,
  To,
  MatchableRoute,
  PathPattern,
  PathMatch,
  RouteMatch,
} from './types';
export type { Action, History, Location } from './history';
export type {
  RouteProps,
  RouteErrorBoundaryProps,
  LinkProps,
  NavLinkProps,
} from './components';
export type { UIMatch } from './hooks';
export type { ScrollRestorationProps } from './scroll';
export type {
  RouteComponent,
  LoaderFunction,
  LoaderFunctionArgs,
  RouteModule,
  RouteObject,
  DataRoute,
  DataRouteMatch,
  Navigation,
  RouterState,
  HydrationData,
  NavigateOptions,
  Priority,
  RouterOptions,
  Router,
  BrowserRouterOptions,
  MemoryRouterOptions,
} from './router';
