import type { AgentBridge } from 'lithent/agent';
import { blockWatchers } from './blocker';
import { renderErrorHandlers } from './context';
import {
  DataWithResponseInit,
  isRedirectResponse,
  isRouteErrorResponse,
} from './errors';
import { watchFetchers } from './fetcher';
import type { Action, Location } from './history';
import { toDataRoutes } from './router';
import type {
  DataRoute,
  RouteModule,
  RouteObject,
  Router,
  RouterState,
} from './router';

/**
 * `@lithent/router/recorder`: what the router and the agent bridge did, as an
 * adapter for `createFlightRecorder({ adapters })` of `@axtape/core/recorder`
 * (docs/ax-recorder). Made for production: it keeps names, states, times, and
 * paths, never values, and it sends and stores nothing by itself.
 */

type Task<Result extends string> = {
  /** `Date.now()` at the start. `at - Date.parse(tape.startedAt)` is the tape's `t`. */
  at: number;
  /** Missing while the task was still running. */
  result?: Result;
  ms?: number;
  /** The order in which tasks finished; times alone cannot tell within 1 ms. */
  done?: number;
};

type Place = {
  /** Emails, phone numbers, card numbers, and tokens are masked. */
  path: string;
  /** Names of the query parameters, without their values. */
  query?: string[];
};

export type RecordedNavigation = Task<'ok' | 'error' | 'replaced'> &
  Place & {
    kind: 'navigation';
    /** Set for a form or data submission. */
    method?: string;
    /** Where it ended, when that is not `path`. */
    to?: string;
    action?: Action;
    routes?: string[];
  };

export type RecordedRouteCall = Task<
  'ok' | 'error' | 'redirect' | 'aborted'
> & {
  kind: 'loader' | 'clientLoader' | 'action' | 'clientAction';
  route: string;
  status?: number;
};

export type RecordedFetcher = Task<'ok' | 'error' | 'aborted'> &
  Place & { kind: 'fetcher'; key: string; method: string };

export type RecordedAgentAction = Task<string> & {
  kind: 'agentAction';
  tool: string;
  /** Names of the declared parameters that were given. */
  args: string[];
};

export type RecordedBlock = Place & { at: number; kind: 'blocked' };

export type RecordedScroll = {
  at: number;
  kind: 'scroll';
  x: number;
  y: number;
};

export type RecordedError = {
  at: number;
  kind: 'error';
  message: string;
  route?: string;
  status?: number;
};

export type LithentRecorderEvent =
  | RecordedNavigation
  | RecordedRouteCall
  | RecordedFetcher
  | RecordedAgentAction
  | RecordedBlock
  | RecordedScroll
  | RecordedError;

export type LithentRecorderTrace = {
  events: LithentRecorderEvent[];
  /** How many older events the buffer discarded. */
  droppedEvents?: number;
};

export type LithentRecorderOptions = {
  /** Record the tools an agent calls on this bridge. */
  bridge?: AgentBridge;
  /**
   * Called once per error that a route's error view or `capture` took, after
   * it is in the buffer: the place to export the tape and send it. Not called
   * for a 4xx response, such as the 404 of an unknown address.
   */
  onError?: (error: unknown) => unknown;
  /** The oldest events are discarded beyond this many (default `100`). */
  maxEvents?: number;
};

export type LithentRecorder = {
  readonly name: 'lithent';
  captureTurnTrace(): LithentRecorderTrace;
  /**
   * Makes a router and records it from its first loader on:
   * `connect(createBrowserRouter, routes, options)`.
   */
  connect<R extends Router, Rest extends unknown[]>(
    create: (routes: RouteObject[], ...rest: Rest) => R,
    routes: RouteObject[],
    ...rest: Rest
  ): R;
  /** Records an error the router does not see: `<ErrorBoundary onError={lithent.capture}>`. */
  capture(error: unknown): void;
  clear(): void;
  dispose(): void;
};

/** The same patterns as `@axtape/core/recorder`. */
const PII = [
  /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
  /\b(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]+\b/gi,
  /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/g,
  /\b(?:\d[ -]*?){13,19}\b/g,
  /(?:\+?\d{1,3}[\s.-]?)?(?:\(?\d{2,4}\)?[\s.-]?)\d{3,4}[\s.-]?\d{4}\b/g,
];

const mask = (text: string) =>
  PII.reduce((masked, re) => masked.replace(re, '[REDACTED]'), text).slice(
    0,
    160
  );

/** `john%40example.com` is an email too. A path without one is kept as it is. */
const maskPath = (path: string) => {
  let plain = path;
  try {
    plain = decodeURIComponent(path);
  } catch {
    // Not valid encoding: masked as it is.
  }
  const masked = mask(plain);
  return masked === plain ? path : masked;
};

const placeOf = ({
  pathname,
  search,
}: Pick<Location, 'pathname' | 'search'>) => {
  const query = Array.from(new URLSearchParams(search).keys(), mask);
  return { path: maskPath(pathname), ...(query.length ? { query } : null) };
};

const statusOf = (value: unknown) =>
  value instanceof Response || isRouteErrorResponse(value)
    ? value.status
    : value instanceof DataWithResponseInit
      ? value.init.status
      : undefined;

const messageOf = (error: unknown) => {
  if (statusOf(error)) return (error as Response).statusText || '';
  try {
    return String(error);
  } catch {
    return typeof error;
  }
};

const ROUTE_CALLS = [
  'loader',
  'clientLoader',
  'action',
  'clientAction',
] as const;
type RouteCall = (args: { request: Request }) => unknown;

/** Makes the adapter. Start the flight recorder first, then `connect` the router. */
export const createLithentRecorder = ({
  bridge,
  onError,
  maxEvents = 100,
}: LithentRecorderOptions = {}): LithentRecorder => {
  const cleanups: (() => void)[] = [];
  const reported = new WeakSet<object>();
  let events: LithentRecorderEvent[] = [];
  let dropped = 0;
  let finished = 0;
  let disposed = false;
  let watchesScroll = false;

  const push = <E extends LithentRecorderEvent>(event: Omit<E, 'at'>): E => {
    const recorded = { at: Date.now(), ...event } as E;
    events.push(recorded);
    if (events.length > maxEvents) {
      events.shift();
      dropped += 1;
    }
    return recorded;
  };

  const finish = <E extends Task<string>>(
    event: E,
    result: NonNullable<E['result']>,
    more?: Partial<E>
  ) =>
    Object.assign(event, more, {
      result,
      ms: Date.now() - event.at,
      done: ++finished,
    });

  const capture = (error: unknown, route?: string) => {
    if (disposed) return;
    if (error && typeof error === 'object') {
      if (reported.has(error)) return;
      reported.add(error);
    }
    const status = statusOf(error);
    push<RecordedError>({
      kind: 'error',
      ...(route ? { route } : null),
      ...(status ? { status } : null),
      message: mask(messageOf(error)),
    });
    if (onError && !(status && status >= 400 && status < 500)) {
      // Not in the middle of a render, and a failure of its own stays here.
      Promise.resolve()
        .then(() => onError(error))
        .catch(e => console.error(e));
    }
  };

  const watchCall = (
    kind: RecordedRouteCall['kind'],
    route: string,
    run: RouteCall
  ): RouteCall => {
    const watched = function (this: unknown, args: { request: Request }) {
      if (disposed) return run.call(this, args);
      const event = push<RecordedRouteCall>({ kind, route });
      const end = (value: unknown, failed?: boolean) => {
        const status = statusOf(value);
        finish(
          event,
          args.request.signal.aborted
            ? 'aborted'
            : isRedirectResponse(value)
              ? 'redirect'
              : failed
                ? 'error'
                : 'ok',
          status ? { status } : undefined
        );
      };
      const fail = (error: unknown) => end(error, true);
      let value: unknown;
      try {
        value = run.call(this, args);
      } catch (error) {
        fail(error);
        throw error;
      }
      if (value && typeof (value as Promise<unknown>).then === 'function') {
        // The same promise for a promise. A query builder runs its query each
        // time `then` is called: the router gets the promise of this one call.
        const promise = Promise.resolve(value);
        promise.then(end, fail);
        return promise;
      }
      end(value);
      return value;
    };
    // `clientLoader.hydrate`
    return Object.assign(watched, run);
  };

  const watchCalls = (from: DataRoute | RouteModule, route: string) => {
    const watched: Partial<Record<RecordedRouteCall['kind'], RouteCall>> = {};
    ROUTE_CALLS.forEach(kind => {
      const run = from[kind] as RouteCall | undefined;
      if (run) watched[kind] = watchCall(kind, route, run);
    });
    return watched as Partial<RouteModule>;
  };

  const watchRoutes = (routes: DataRoute[]) =>
    routes.forEach(route => {
      const { id, lazy, children } = route;
      Object.assign(route, watchCalls(route, id));
      if (lazy) {
        route.lazy = () =>
          lazy().then(module => ({ ...module, ...watchCalls(module, id) }));
      }
      if (children) watchRoutes(children);
    });

  const watchNavigation = (router: Router, first: RecordedNavigation) => {
    type Current = {
      event: RecordedNavigation;
      location: Location;
      formData?: FormData;
    };
    const { location: initial, navigation: loading } = router.state;
    let shown = loading.state === 'idle' ? undefined : initial;
    let errors: RouterState['errors'] = null;
    let current: Current | null = {
      event: Object.assign(first, placeOf(initial)),
      location: initial,
    };
    const start = (location: Location, method?: string): Current => ({
      event: push<RecordedNavigation>({
        kind: 'navigation',
        ...placeOf(location),
        ...(method ? { method } : null),
      }),
      location,
    });

    const observe = (state: RouterState) => {
      const { navigation, location } = state;
      const moved = location !== shown;
      const end = ({ event }: Current) => {
        const { path } = placeOf(location);
        finish(event, state.errors ? 'error' : 'ok', {
          ...(path === event.path ? null : { to: path }),
          ...(moved ? { action: state.historyAction } : null),
          routes: state.matches.map(match => match.route.id),
        });
        current = null;
      };
      if (moved) {
        if (current && current.location !== location) {
          finish(current.event, 'replaced');
          current = null;
        }
        end(current || start(location));
        shown = location;
      }
      if (navigation.state !== 'idle') {
        const { formData, formMethod } = navigation;
        if (
          current &&
          (current.location === navigation.location ||
            (formData && current.formData === formData))
        ) {
          // The reload after an action belongs to its submission.
          current.location = navigation.location;
        } else {
          if (current) finish(current.event, 'replaced');
          current = start(navigation.location, formMethod);
          current.formData = formData;
        }
      } else if (current && state === router.state) {
        // It ended where it was: the first load, or an action that failed. With
        // a view transition an older state can arrive after a newer one.
        end(current);
      }

      const before = errors;
      errors = state.errors;
      for (const id in errors) {
        if (!before || !Object.is(before[id], errors[id])) {
          capture(errors[id], state.errorSources?.[id] ?? id);
        }
      }
    };

    observe(router.state);
    cleanups.push(router.subscribe(observe));
  };

  const watchFetcherRuns = (router: Router) => {
    const running = new Map<
      string,
      { event: RecordedFetcher; controller: AbortController }
    >();
    cleanups.push(
      watchFetchers(router, records => {
        running.forEach(({ event, controller }, key) => {
          const record = records.get(key);
          if (record && record.controller === controller) return;
          running.delete(key);
          finish(
            event,
            controller.signal.aborted
              ? 'aborted'
              : record && record.failed
                ? 'error'
                : 'ok'
          );
        });
        records.forEach(({ controller, target, snapshot }, key) => {
          if (!controller || !target || running.has(key)) return;
          running.set(key, {
            controller,
            event: push<RecordedFetcher>({
              kind: 'fetcher',
              key: mask(key),
              method: snapshot.formMethod || 'GET',
              ...placeOf(target),
            }),
          });
        });
      })
    );
  };

  const watchScroll = () => {
    if (watchesScroll || typeof window === 'undefined') return;
    watchesScroll = true;
    const onScroll = () => {
      const last = events.length - 1;
      // The first position (what a restoration did) and the last one stay.
      if (
        events[last]?.kind === 'scroll' &&
        events[last - 1]?.kind === 'scroll'
      )
        events.pop();
      push<RecordedScroll>({
        kind: 'scroll',
        x: Math.round(window.scrollX),
        y: Math.round(window.scrollY),
      });
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    cleanups.push(() => window.removeEventListener('scroll', onScroll));
  };

  const watchBridge = (target: AgentBridge) => {
    const { callTool } = target;
    const watched: AgentBridge['callTool'] = (name, args) => {
      if (disposed) return callTool(name, args);
      let given: string[] = [];
      try {
        const tool = target.listTools().find(t => t.name === name);
        given = Object.keys(tool ? tool.inputSchema.properties : {}).filter(
          param => args && param in args
        );
      } catch {
        // Arguments that cannot be read; the bridge answers INVALID_PARAMS.
      }
      const event = push<RecordedAgentAction>({
        kind: 'agentAction',
        tool: mask(String(name)),
        args: given,
      });
      const call = callTool(name, args);
      call.then(
        result => finish(event, result.ok ? 'ok' : result.error.code),
        () => finish(event, 'EXECUTION_ERROR')
      );
      return call;
    };
    target.callTool = watched;
    cleanups.push(() => {
      if (target.callTool === watched) target.callTool = callTool;
    });
  };

  if (bridge) watchBridge(bridge);

  return {
    name: 'lithent',
    captureTurnTrace: () => ({
      events: events.map(event => ({ ...event })),
      ...(dropped ? { droppedEvents: dropped } : null),
    }),
    connect: (create, routes, ...rest) => {
      const watched = toDataRoutes(routes);
      if (disposed) return create(watched, ...rest);
      watchRoutes(watched);
      // In front of the loaders, which start while the router is made.
      const first = push<RecordedNavigation>({ kind: 'navigation', path: '' });
      const router = create(watched, ...rest);
      renderErrorHandlers.set(router, error => capture(error));
      blockWatchers.set(router, location =>
        push<RecordedBlock>({ kind: 'blocked', ...placeOf(location) })
      );
      cleanups.push(() => {
        renderErrorHandlers.delete(router);
        blockWatchers.delete(router);
      });
      watchFetcherRuns(router);
      watchScroll();
      watchNavigation(router, first);
      return router;
    },
    capture: error => capture(error),
    clear: () => {
      events = [];
      dropped = 0;
    },
    dispose: () => {
      disposed = true;
      cleanups.splice(0).forEach(cleanup => cleanup());
    },
  };
};
