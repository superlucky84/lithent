import {
  getComponentKey,
  h,
  mount,
  mountCallback,
  mountReadyCallback,
  useRenew,
} from 'lithent';
import type { CompKey, MiddleStateWDom, TagFunction } from 'lithent';
import { ErrorBoundary as Boundary } from 'lithent/helper';
import { isRouteErrorResponse } from './errors';
import {
  appLocation,
  currentContext,
  findContext,
  getMountedRouter,
  registerContext,
  renderErrorHandlers,
  resolveTo,
  routerOf,
  setMountedRouter,
  withContext,
} from './context';
import type { RouteContext } from './context';
import { uiMatches } from './hooks';
import type { UIMatch } from './hooks';
import { serverRendered } from './router';
import type {
  DataRoute,
  LoaderData,
  PreloadStrategy,
  RouteComponent,
  Router,
  RouterState,
  SearchData,
} from './router';
import type { Params, To } from './types';

// The router's components, drawn with lithent (docs/router DESIGN §6, §7.4).

/** Props of a route component: `mount<RouteProps<typeof loader, typeof validateSearch>>(…)`. */
export type RouteProps<L = unknown, S = unknown> = {
  loaderData: LoaderData<L>;
  params: Params;
  matches: UIMatch[];
  search: SearchData<S>;
};

/**
 * Props of a route's `ErrorBoundary` export. Named apart from
 * `lithent/helper`'s `ErrorBoundaryProps` (`{ fallback, onError }`).
 */
export type RouteErrorBoundaryProps = { error: unknown; params: Params };

const asTag = (component: RouteComponent | TagFunction) =>
  component as unknown as TagFunction;

/** True while a route is still waiting on its initial load or SSR clientLoader hydration. */
export const isRouteLoading = (
  router: Router,
  state: RouterState,
  route: DataRoute
) =>
  !state.initialized &&
  (!!route.lazy ||
    (serverRendered.has(router)
      ? !!route.clientLoader?.hydrate
      : !!(
          (route.loader || route.hasServerLoader || route.clientLoader) &&
          !(route.id in state.loaderData)
        )));

/** Drawn for an error no route has an `ErrorBoundary` for. */
const DefaultErrorView = /*#__PURE__*/ mount<{ error: unknown }>(
  () =>
    ({ error }) =>
      isRouteErrorResponse(error) ? (
        <h2>
          {error.status} {error.statusText}
        </h2>
      ) : (
        <div>
          <h2>Unexpected Application Error!</h2>
          <p>{error instanceof Error ? error.message : String(error)}</p>
        </div>
      )
);

/**
 * What one match draws: its error view, its fallback or its component; for
 * the root route, inside its `Layout` when it has one.
 */
const drawMatch = (context: RouteContext): MiddleStateWDom => {
  const { router, index, resets } = context;
  const { state } = router;
  const match = state.matches[index];
  if (!match) return null;
  const { route, params } = match;
  const View = route.ErrorBoundary || (index ? null : DefaultErrorView);
  let element: MiddleStateWDom;

  if (state.errors && route.id in state.errors) {
    element = View
      ? h(asTag(View), { error: state.errors[route.id], params })
      : null;
  } else if (isRouteLoading(router, state, route)) {
    element = route.HydrateFallback
      ? h(asTag(route.HydrateFallback), {})
      : null;
  } else {
    element = route.Component
      ? h(asTag(route.Component), {
          loaderData: state.loaderData[route.id],
          params,
          matches: uiMatches(state),
          search: state.searchData[route.id],
        })
      : h(Outlet, {});
    // A render error under this route draws its error view in place (DC-11).
    if (View) {
      element = h(
        Boundary as unknown as TagFunction,
        {
          fallback: (error: unknown, reset: () => void) => {
            resets.add(reset);
            return h(asTag(View), { error, params });
          },
          onError: renderErrorHandlers.get(router),
        },
        element
      );
    }
  }
  return route.Layout && !index ? h(asTag(route.Layout), {}, element) : element;
};

/**
 * One match. Drawn with the route id as key, so another route is a new
 * instance and the same route with new params is the same one (DC-7). The
 * route component is made inside this render, with the route context on the
 * stack, so everything it makes at once knows where it is.
 */
const RouteRenderer: TagFunction = /*#__PURE__*/ mount<RouteContext>(
  (_renew, props) => {
    const context: RouteContext = { ...props };
    registerContext(getComponentKey() as CompKey, context);
    return (): MiddleStateWDom => {
      context.router = props.router;
      context.index = props.index;
      context.resets = props.resets;
      return withContext(context, () => drawMatch(context));
    };
  }
) as unknown as TagFunction;

export const drawRoute = (
  router: Router,
  index: number,
  resets: Set<() => void>
): MiddleStateWDom => {
  const match = router.state.matches[index];
  return match
    ? [
        h(RouteRenderer, {
          key: match.route.id,
          router,
          index,
          resets,
        }),
      ]
    : null;
};

export type RouterProviderProps = {
  router: Router;
  /**
   * Mount without registering as the document's single router (DC-29): lets a
   * second memory router live on the same page alongside the main app, paired
   * with `createRouterHooks(router)`.
   */
  isolated?: boolean;
};

/**
 * Draws the current location's matches from the root. A document can have one
 * non-isolated provider mounted at a time (DC-20); pass `isolated` for a
 * secondary memory router on the same page (DC-29).
 */
export const RouterProvider = /*#__PURE__*/ mount<RouterProviderProps>(
  (renew, props) => {
    const { router, isolated } = props;
    const alreadyMounted = () =>
      new Error(
        'One RouterProvider per document: unmount the other one first.'
      );
    if (!isolated && getMountedRouter()) throw alreadyMounted();
    const resets = new Set<() => void>();
    let seen = router.state;

    mountCallback(() => {
      if (!isolated) {
        if (getMountedRouter()) throw alreadyMounted();
        setMountedRouter(router);
      }
      const update = () => {
        const moved = router.state.location !== seen.location;
        const changed = router.state !== seen;
        seen = router.state;
        if (changed) renew();
        // A navigation clears the route errors, render errors included: after
        // the boundaries get the new route elements (docs/router DESIGN §7.4).
        if (moved) {
          resets.forEach(reset => reset());
          resets.clear();
        }
      };
      update();
      const unsubscribe = router.subscribe(update);
      return () => {
        unsubscribe();
        if (!isolated && getMountedRouter() === router) setMountedRouter(null);
      };
    });

    return () => drawRoute(router, 0, resets);
  }
);

/**
 * The next match. Made at once inside a route, it knows its route from the
 * stack. Made later inside a component already on screen, it finds the route
 * by its parent chain before it is painted and draws then.
 */
export const Outlet: TagFunction = /*#__PURE__*/ mount(renew => {
  const key = getComponentKey() as CompKey;
  let context = currentContext();
  if (!context) {
    mountReadyCallback(() => {
      context = findContext(key);
      if (context) renew();
    });
  }
  return (): MiddleStateWDom =>
    context
      ? drawRoute(context.router, context.index + 1, context.resets)
      : null;
}) as unknown as TagFunction;

export type LinkProps = {
  to: To;
  replace?: boolean;
  state?: unknown;
  preventScrollReset?: boolean;
  /** Preload strategy (`'intent' | 'render' | 'none'`); overrides router `defaultPreload` (DC-32). */
  preload?: PreloadStrategy;
  [attribute: string]: unknown;
};

type ClickHandler = (event: MouseEvent) => void;
type EventHandler = (event: Event) => void;

type NavLinkState = { isActive: boolean; isPending: boolean };

export type NavLinkProps = LinkProps & {
  end?: boolean;
  class?: string | ((state: NavLinkState) => string);
};

const isAt = (pathname: string, target: string, end?: boolean) =>
  pathname === target ||
  (!end && target !== '/' && pathname.startsWith(target + '/'));

/**
 * Shared link engine for `<Link>` and `<NavLink>`: resolves route context
 * (sync or late-mounted under an `isolated` `RouterProvider`), manages
 * `'intent'`/`'render'` preloading, and optionally subscribes for `NavLink`.
 */
const useLink = (props: NavLinkProps, children: unknown[], watch?: boolean) => {
  const renew = useRenew();
  const key = getComponentKey() as CompKey;
  let context = currentContext();
  let fallback = context ? context.router : getMountedRouter();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let warmed: Router | null = null;
  let active: Router | null = null;
  let unsub: (() => void) | null = null;
  let seen: RouterState | null = null;
  let mounted = false;

  const getRouter = () => (context ? context.router : fallback);
  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  const bind = (router: Router | null) => {
    if (!router) return;
    if (
      warmed !== router &&
      (props.preload ?? router.defaultPreload) === 'render'
    ) {
      warmed = router;
      router.preloadRoute(resolveTo(router, context, props.to));
    }
    if (watch && active !== router) {
      if (unsub) unsub();
      active = router;
      const sync = () => {
        const s = router.state;
        if (
          !seen ||
          s.location !== seen.location ||
          s.navigation !== seen.navigation
        ) {
          seen = s;
          renew();
        }
      };
      sync();
      unsub = router.subscribe(sync);
    }
  };

  if (!context) {
    mountReadyCallback(() => {
      const found = findContext(key);
      if (found) {
        context = found;
        fallback = found.router;
        if (mounted) bind(found.router);
        renew();
      } else if (!fallback) {
        routerOf(watch ? 'NavLink' : 'Link');
      }
    });
  }

  mountCallback(() => {
    mounted = true;
    bind(getRouter());
    return () => {
      mounted = false;
      cancel();
      if (unsub) unsub();
      unsub = active = null;
    };
  });

  return () => {
    const router = getRouter();
    if (!router) {
      if (typeof document === 'undefined') routerOf(watch ? 'NavLink' : 'Link');
      return null;
    }
    const {
      to,
      replace,
      state,
      preventScrollReset,
      preload,
      onClick,
      end,
      class: className,
      ...rest
    } = props;
    const target = resolveTo(router, context, to);
    const extra: Record<string, unknown> = {};

    if ((preload ?? router.defaultPreload) === 'intent') {
      const schedule = () => {
        cancel();
        if (router.preloadDelay <= 0) router.preloadRoute(target);
        else
          timer = setTimeout(() => {
            timer = null;
            router.preloadRoute(target);
          }, router.preloadDelay);
      };
      for (const [k, fn] of [
        ['onMouseEnter', schedule],
        ['onFocus', schedule],
        ['onMouseLeave', cancel],
        ['onBlur', cancel],
      ] as const) {
        const prev = rest[k];
        extra[k] = (e: Event) => {
          if (typeof prev === 'function') (prev as EventHandler)(e);
          fn();
        };
      }
    }

    if (watch) {
      const s = (seen = router.state);
      const isActive = isAt(
        appLocation(router, s.location).pathname,
        target.pathname,
        end
      );
      const isPending =
        s.navigation.state === 'loading' &&
        isAt(
          appLocation(router, s.navigation.location).pathname,
          target.pathname,
          end
        );
      extra.class =
        typeof className === 'function'
          ? className({ isActive, isPending })
          : className;
      if (isActive) extra['aria-current'] = 'page';
    } else if (className !== undefined) {
      extra.class = className;
    }

    const click: ClickHandler = event => {
      if (onClick) (onClick as ClickHandler)(event);
      if (
        !event.defaultPrevented &&
        !event.button &&
        (!rest.target || rest.target === '_self') &&
        rest.download == null &&
        !(event.metaKey || event.altKey || event.ctrlKey || event.shiftKey)
      ) {
        event.preventDefault();
        router.navigate(target, { replace, state, preventScrollReset });
      }
    };

    return h(
      'a',
      { ...rest, ...extra, href: router.createHref(target), onClick: click },
      ...(children as MiddleStateWDom[])
    );
  };
};

/**
 * `<a href>` that navigates without reloading on a plain left click. A
 * relative `to` starts from the route the link is drawn under.
 */
export const Link = /*#__PURE__*/ mount<LinkProps>((_renew, props, children) =>
  useLink(props as NavLinkProps, children)
);

/** A Link that knows whether it points at the current or the pending location. */
export const NavLink = /*#__PURE__*/ mount<NavLinkProps>(
  (_renew, props, children) => useLink(props, children, true)
);
