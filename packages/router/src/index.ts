/** Augmented by the generated +register.d.ts in framework mode. */
export interface Register {}
export { href } from './href';
export { matchRoutes, matchPath } from './match';
export { resolvePath, createPath, parsePath } from './path';
export {
  createRouter,
  createBrowserRouter,
  createMemoryRouter,
} from './router';
export { createHashRouter } from './hash-router';
export {
  createBrowserHistory,
  createMemoryHistory,
  createHashHistory,
} from './history';
export { redirect, data, isRouteErrorResponse, ErrorResponse } from './errors';
export { RouterProvider, Outlet, Link, NavLink } from './components';
export { submit } from './action';
export { Form } from './form';
export { useFetcher, useFetchers } from './fetcher';
export { useBlocker } from './blocker';
export { useViewTransitionState } from './view-transition';
export { createContext, RouterContextProvider } from './route-context';
export { Meta, Links } from './head';
export { ScrollRestoration } from './scroll';
export { Scripts } from './scripts';
export {
  useParams,
  useLocation,
  useNavigation,
  useRevalidator,
  useBeforeUnload,
  useMatches,
  useRouteLoaderData,
  useRouteSearch,
  useActionData,
  useSearchParams,
  useNavigate,
  useSubmit,
  createRouterHooks,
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
export type { HashRouterOptions } from './hash-router';
export type { RouterContext } from './route-context';
export type {
  RouterProviderProps,
  RouteProps,
  RouteErrorBoundaryProps,
  LinkProps,
  NavLinkProps,
} from './components';
export type { FormProps } from './form';
export type {
  Fetcher,
  FetcherForm,
  FetcherFormProps,
  FetcherSnapshot,
  FetcherState,
  FetcherSubmitOptions,
  UseFetcherOptions,
} from './fetcher';
export type {
  Blocker,
  BlockerFunction,
  BlockerFunctionArgs,
  BlockerState,
} from './blocker';
export type {
  MetaDescriptor,
  MetaArgs,
  MetaFunction,
  LinkDescriptor,
  LinksFunction,
} from './head';
export type { UIMatch, BoundRouterHooks, Revalidator } from './hooks';
export type { ScrollRestorationProps } from './scroll';
export type { ScriptsProps } from './scripts';
export type {
  RouteComponent,
  StandardSchema,
  StandardSchemaResult,
  SearchValidator,
  SearchData,
  PreloadStrategy,
  InvalidateOptions,
  LoaderData,
  LoaderFunction,
  LoaderFunctionArgs,
  ClientLoaderFunction,
  ClientLoaderFunctionArgs,
  FormMethod,
  FormEncType,
  ActionData,
  ActionFunction,
  ActionFunctionArgs,
  ClientActionFunction,
  ClientActionFunctionArgs,
  HeadersArgs,
  HeadersFunction,
  MiddlewareFunction,
  MiddlewareFunctionArgs,
  ClientMiddlewareFunction,
  ClientMiddlewareFunctionArgs,
  SubmitTarget,
  SubmitOptions,
  ShouldRevalidateFunction,
  ShouldRevalidateFunctionArgs,
  NavigationSubmission,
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
export type {
  InferRouteData,
  InferLoaderData,
  InferActionData,
  InferSearchData,
  CreateRouteMatch,
  CreateLoaderArgs,
  CreateClientLoaderArgs,
  CreateActionArgs,
  CreateClientActionArgs,
  CreateMiddlewareArgs,
  CreateClientMiddlewareArgs,
  CreateComponentProps,
  CreateErrorBoundaryProps,
  CreateMetaArgs,
  CreateShouldRevalidateArgs,
} from './route-types';
