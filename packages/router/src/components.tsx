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
  resolveTo,
  routerOf,
  setMountedRouter,
  withContext,
} from './context';
import type { RouteContext } from './context';
import { useLocation, useNavigation, uiMatches } from './hooks';
import type { UIMatch } from './hooks';
import type { DataWithResponseInit } from './errors';
import type {
  LoaderFunction,
  NavigateOptions,
  Router,
  RouteComponent,
} from './router';
import type { Params, To } from './types';

// The router's components, drawn with lithent (docs/router DESIGN §6, §7.4).

type LoaderData<L> = L extends LoaderFunction
  ? Exclude<Awaited<ReturnType<L>>, Response> extends infer D
    ? D extends DataWithResponseInit<infer T>
      ? T
      : D
    : never
  : unknown;

/** Props of a route component: `mount<RouteProps<typeof loader>>(…)`. */
export type RouteProps<L = unknown> = {
  loaderData: LoaderData<L>;
  params: Params;
  matches: UIMatch[];
};

/**
 * Props of a route's `ErrorBoundary` export. Named apart from
 * `lithent/helper`'s `ErrorBoundaryProps` (`{ fallback, onError }`).
 */
export type RouteErrorBoundaryProps = { error: unknown; params: Params };

const asTag = (component: RouteComponent | TagFunction) =>
  component as unknown as TagFunction;

/** Drawn for an error no route has an `ErrorBoundary` for. */
const DefaultErrorView = mount<{ error: unknown }>(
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

/** What one match draws: its error view, its fallback or its component. */
const drawMatch = (context: RouteContext): MiddleStateWDom => {
  const { router, index, resets } = context;
  const { state } = router;
  const match = state.matches[index];
  if (!match) return null;
  const { route, params } = match;
  const View = route.ErrorBoundary || (index ? null : DefaultErrorView);

  if (state.errors && route.id in state.errors) {
    return View
      ? h(asTag(View), { error: state.errors[route.id], params })
      : null;
  }
  if (
    !state.initialized &&
    (route.lazy || (route.loader && !(route.id in state.loaderData)))
  ) {
    return route.HydrateFallback ? h(asTag(route.HydrateFallback), {}) : null;
  }
  const element: MiddleStateWDom = route.Component
    ? h(asTag(route.Component), {
        loaderData: state.loaderData[route.id],
        params,
        matches: uiMatches(state),
      })
    : h(Outlet, {});
  // A render error under this route draws its error view in place (DC-11).
  return View
    ? h(
        Boundary as unknown as TagFunction,
        {
          fallback: (error: unknown, reset: () => void) => {
            resets.add(reset);
            return h(asTag(View), { error, params });
          },
        },
        element
      )
    : element;
};

/**
 * One match. Drawn with the route id as key, so another route is a new
 * instance and the same route with new params is the same one (DC-7). The
 * route component is made inside this render, with the route context on the
 * stack, so everything it makes at once knows where it is.
 */
const RouteRenderer: TagFunction = mount<RouteContext>((_renew, props) => {
  const context: RouteContext = { ...props };
  registerContext(getComponentKey() as CompKey, context);
  return (): MiddleStateWDom => {
    context.router = props.router;
    context.index = props.index;
    context.resets = props.resets;
    return withContext(context, () => drawMatch(context));
  };
}) as unknown as TagFunction;

const drawRoute = (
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

/**
 * Draws the current location's matches from the root. A document can have one
 * mounted at a time (DC-20): with one, the read functions of a component
 * mounted later always know which router to read.
 */
export const RouterProvider = mount<{ router: Router }>((renew, props) => {
  const { router } = props;
  const alreadyMounted = () =>
    new Error(
      'A RouterProvider is already mounted. A document can have one at a time: check that the previous one was unmounted.'
    );
  if (getMountedRouter()) throw alreadyMounted();
  const resets = new Set<() => void>();
  let seen = router.state;

  mountCallback(() => {
    if (getMountedRouter()) throw alreadyMounted();
    setMountedRouter(router);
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
      if (getMountedRouter() === router) setMountedRouter(null);
    };
  });

  return () => drawRoute(router, 0, resets);
});

/**
 * The next match. Made at once inside a route, it knows its route from the
 * stack. Made later inside a component already on screen, it finds the route
 * by its parent chain before it is painted and draws then.
 */
export const Outlet: TagFunction = mount(renew => {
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
  [attribute: string]: unknown;
};

type ClickHandler = (event: MouseEvent) => void;

const linkClick =
  (
    router: Router,
    props: LinkProps,
    target: ReturnType<typeof resolveTo>
  ): ClickHandler =>
  event => {
    const own = props.onClick as ClickHandler | undefined;
    if (own) own(event);
    const frame = props.target as string | undefined;
    if (
      event.defaultPrevented ||
      event.button !== 0 ||
      (frame && frame !== '_self') ||
      props.download != null ||
      event.metaKey ||
      event.altKey ||
      event.ctrlKey ||
      event.shiftKey
    ) {
      return;
    }
    event.preventDefault();
    const options: NavigateOptions = {
      replace: props.replace,
      state: props.state,
      preventScrollReset: props.preventScrollReset,
    };
    router.navigate(target, options);
  };

const linkAttributes = (props: LinkProps) => {
  const attributes: Record<string, unknown> = {};
  for (const name in props) {
    if (
      name !== 'to' &&
      name !== 'replace' &&
      name !== 'state' &&
      name !== 'preventScrollReset' &&
      name !== 'onClick' &&
      name !== 'end' &&
      name !== 'children'
    ) {
      attributes[name] = props[name];
    }
  }
  return attributes;
};

/**
 * `<a href>` that navigates without reloading on a plain left click. A
 * relative `to` starts from the route the link is drawn under.
 */
export const Link = mount<LinkProps>((_renew, props, children) => {
  const link = useLinkContext();
  return () => {
    const router = link.router();
    const target = link.resolve(props.to);
    return h(
      'a',
      {
        ...linkAttributes(props),
        href: router.createHref(target),
        onClick: linkClick(router, props, target),
      },
      ...children
    );
  };
});

type NavLinkState = { isActive: boolean; isPending: boolean };

export type NavLinkProps = {
  to: To;
  replace?: boolean;
  state?: unknown;
  preventScrollReset?: boolean;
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
export const NavLink = mount<NavLinkProps>((_renew, props, children) => {
  const link = useLinkContext();
  const location = useLocation();
  const navigation = useNavigation();
  return () => {
    const router = link.router();
    const target = link.resolve(props.to);
    const pending = navigation.value;
    const isActive = isAt(location.value.pathname, target.pathname, props.end);
    const isPending =
      pending.state === 'loading' &&
      isAt(
        appLocation(router, pending.location).pathname,
        target.pathname,
        props.end
      );
    const className =
      typeof props.class === 'function'
        ? props.class({ isActive, isPending })
        : props.class;
    return h(
      'a',
      {
        ...linkAttributes(props as LinkProps),
        class: className,
        ...(isActive ? { 'aria-current': 'page' } : null),
        href: router.createHref(target),
        onClick: linkClick(router, props as LinkProps, target),
      },
      ...children
    );
  };
});
