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
import { useLocation, useNavigation, uiMatches } from './hooks';
import type { UIMatch } from './hooks';
import type {
  LoaderData,
  PreloadStrategy,
  RouteComponent,
  Router,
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
  } else if (
    !state.initialized &&
    (route.lazy ||
      ((route.loader || route.hasServerLoader || route.clientLoader) &&
        !(route.id in state.loaderData)) ||
      route.clientLoader?.hydrate)
  ) {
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

/** The router and route of a link, with the same late lookup as Outlet. */
const useLinkContext = () => {
  const renew = useRenew();
  const key = getComponentKey() as CompKey;
  let context = currentContext();
  const fallbackRouter = context ? context.router : routerOf('Link');
  if (!context) {
    mountReadyCallback(() => {
      context = findContext(key);
      if (context) renew();
    });
  }
  return {
    router: () => (context ? context.router : fallbackRouter),
    resolve: (to: To) =>
      resolveTo(context ? context.router : fallbackRouter, context, to),
  };
};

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

/** Manages `'intent'` and `'render'` preload timers for a Link or NavLink. */
const useLinkPreload = (
  link: ReturnType<typeof useLinkContext>,
  props: LinkProps
) => {
  let timer: ReturnType<typeof setTimeout> | null = null;
  const cancel = () => {
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  };
  mountCallback(() => {
    const router = link.router();
    if ((props.preload ?? router.defaultPreload) === 'render') {
      router.preloadRoute(link.resolve(props.to));
    }
    return cancel;
  });

  return (
    router: Router,
    target: ReturnType<typeof resolveTo>,
    currentProps: LinkProps
  ): Record<string, unknown> | null => {
    const strategy = currentProps.preload ?? router.defaultPreload;
    if (strategy !== 'intent') return null;
    const schedule = () => {
      cancel();
      const delay = router.preloadDelay;
      if (delay <= 0) router.preloadRoute(target);
      else
        timer = setTimeout(() => {
          timer = null;
          router.preloadRoute(target);
        }, delay);
    };
    const wrap =
      (existing: unknown, fn: () => void): EventHandler =>
      event => {
        if (typeof existing === 'function') (existing as EventHandler)(event);
        fn();
      };
    return {
      onMouseEnter: wrap(currentProps.onMouseEnter, schedule),
      onFocus: wrap(currentProps.onFocus, schedule),
      onMouseLeave: wrap(currentProps.onMouseLeave, cancel),
      onBlur: wrap(currentProps.onBlur, cancel),
    };
  };
};

/**
 * The `<a>` of a Link or NavLink: the router's own props are taken out, the
 * rest go on the element. A plain left click navigates without reloading.
 */
const anchor = (
  router: Router,
  props: LinkProps,
  target: ReturnType<typeof resolveTo>,
  children: unknown[],
  extra?: Record<string, unknown> | null
) => {
  const {
    to,
    replace,
    state,
    preventScrollReset,
    preload,
    onClick,
    end,
    ...rest
  } = props;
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

/**
 * `<a href>` that navigates without reloading on a plain left click. A
 * relative `to` starts from the route the link is drawn under.
 */
export const Link = /*#__PURE__*/ mount<LinkProps>(
  (_renew, props, children) => {
    const link = useLinkContext();
    const preloadHandlers = useLinkPreload(link, props);
    return () => {
      const router = link.router();
      const target = link.resolve(props.to);
      return anchor(
        router,
        props,
        target,
        children,
        preloadHandlers(router, target, props)
      );
    };
  }
);

type NavLinkState = { isActive: boolean; isPending: boolean };

export type NavLinkProps = {
  to: To;
  replace?: boolean;
  state?: unknown;
  preventScrollReset?: boolean;
  preload?: PreloadStrategy;
  end?: boolean;
  class?: string | ((state: NavLinkState) => string);
  [attribute: string]: unknown;
};

const isAt = (pathname: string, target: string, end?: boolean) =>
  pathname === target ||
  (!end &&
    target !== '/' &&
    pathname.startsWith(target) &&
    pathname.charAt(target.length) === '/');

/** A Link that knows whether it points at the current or the pending location. */
export const NavLink = /*#__PURE__*/ mount<NavLinkProps>(
  (_renew, props, children) => {
    const link = useLinkContext();
    const preloadHandlers = useLinkPreload(link, props as LinkProps);
    const location = useLocation();
    const navigation = useNavigation();
    return () => {
      const router = link.router();
      const target = link.resolve(props.to);
      const pending = navigation.value;
      const isActive = isAt(
        location.value.pathname,
        target.pathname,
        props.end
      );
      const isPending =
        pending.state === 'loading' &&
        isAt(
          appLocation(router, pending.location).pathname,
          target.pathname,
          props.end
        );
      const { class: className } = props;
      return anchor(router, props as LinkProps, target, children, {
        ...preloadHandlers(router, target, props as LinkProps),
        class:
          typeof className === 'function'
            ? className({ isActive, isPending })
            : className,
        ...(isActive ? { 'aria-current': 'page' } : null),
      });
    };
  }
);
