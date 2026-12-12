import type { DataWithResponseInit } from './errors';
import type { Location } from './history';
import type { UIMatch } from './hooks';
import type { RouterContextProvider } from './route-context';
import type { SearchData } from './router';
import type { Params } from './types';

// Pure type-only helpers used by generated `+types/<route>.d.ts` files
// (DC-37, #161). Erased completely at build time (0B browser runtime).

type UnwrapRouteValue<T> =
  Exclude<Awaited<T>, Response> extends infer D
    ? D extends DataWithResponseInit<infer V>
      ? V
      : D
    : never;

/**
 * Extracts unwrapped return data from any route loader/action function,
 * regardless of its narrowed `params`/`search` parameter types.
 */
export type InferRouteData<F> = F extends (...args: never[]) => infer R
  ? UnwrapRouteValue<R>
  : undefined;

type ModuleServerLoaderData<M> = M extends { loader: infer L }
  ? InferRouteData<L>
  : undefined;

export type InferLoaderData<M> = M extends {
  loader: infer L;
  clientLoader: infer C;
}
  ? C extends { hydrate: true }
    ? InferRouteData<C>
    : InferRouteData<L> | InferRouteData<C>
  : M extends { clientLoader: infer C }
    ? InferRouteData<C>
    : M extends { loader: infer L }
      ? InferRouteData<L>
      : undefined;

type ModuleServerActionData<M> = M extends { action: infer A }
  ? InferRouteData<A>
  : undefined;

export type InferActionData<M> = M extends {
  action: infer A;
  clientAction: infer C;
}
  ? InferRouteData<A> | InferRouteData<C>
  : M extends { clientAction: infer C }
    ? InferRouteData<C>
    : M extends { action: infer A }
      ? InferRouteData<A>
      : undefined;

export type InferSearchData<M> = M extends { validateSearch: infer V }
  ? SearchData<V>
  : unknown;

type HasSearchValidator<M> = M extends { validateSearch: unknown }
  ? true
  : false;

export type CreateRouteMatch<Id extends string, P extends Params, M> = {
  id: Id;
  pathname: string;
  params: P;
  data: InferLoaderData<M>;
  handle: M extends { handle: infer H } ? H : unknown;
};

export type CreateLoaderArgs<P extends Params, M> =
  HasSearchValidator<M> extends true
    ? {
        params: P;
        request: Request;
        search: InferSearchData<M>;
        context: RouterContextProvider;
      }
    : {
        params: P;
        request: Request;
        search?: unknown;
        context: RouterContextProvider;
      };

export type CreateClientLoaderArgs<P extends Params, M> = CreateLoaderArgs<
  P,
  M
> & {
  serverLoader: () => Promise<ModuleServerLoaderData<M>>;
};

export type CreateActionArgs<P extends Params> = {
  params: P;
  request: Request;
  context: RouterContextProvider;
};

export type CreateClientActionArgs<
  P extends Params,
  M,
> = CreateActionArgs<P> & {
  serverAction: () => Promise<ModuleServerActionData<M>>;
};

export type CreateMiddlewareArgs<P extends Params> = {
  request: Request;
  params: P;
  context: RouterContextProvider;
};

export type CreateClientMiddlewareArgs<P extends Params> = {
  request: Request;
  params: P;
  context: RouterContextProvider;
};

export type CreateComponentProps<
  P extends Params,
  M,
  Matches extends UIMatch[] = UIMatch[],
> = {
  loaderData: InferLoaderData<M>;
  actionData?: InferActionData<M>;
  search: InferSearchData<M>;
  params: P;
  matches: Matches;
};

export type CreateErrorBoundaryProps<P extends Params, M> = {
  error: unknown;
  params: P;
  loaderData?: InferLoaderData<M>;
  actionData?: InferActionData<M>;
};

export type CreateMetaArgs<
  P extends Params,
  M,
  Matches extends UIMatch[] = UIMatch[],
> = {
  data: InferLoaderData<M>;
  params: P;
  location: Location;
  matches: Matches;
  error?: unknown;
};

export type CreateShouldRevalidateArgs<P extends Params = Params> = Omit<
  import('./router').ShouldRevalidateFunctionArgs,
  'currentParams' | 'nextParams'
> & {
  currentParams: P;
  nextParams: P;
};
