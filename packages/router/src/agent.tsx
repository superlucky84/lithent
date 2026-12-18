import {
  Fragment,
  getComponentKey,
  mount,
  mountCallback,
  updateCallback,
} from 'lithent';
import type { CompKey } from 'lithent';
import {
  defaultAgentBridge,
  registerAgentState,
  registerAgentTool,
  useAgentBridge,
} from 'lithent/agent';
import type {
  ActionConfirmHandler,
  AgentBridge,
  ParamSpec,
} from 'lithent/agent';
import { submit } from './action';
import { componentRouter } from './components';
import { appLocation, currentContext, paramsOf } from './context';
import { isRouteErrorResponse } from './errors';
import type { Register } from './index';
import { matchPath } from './match';
import { createPath, joinPaths, normalizePathname, resolvePath } from './path';
import type {
  DataRoute,
  DataRouteMatch,
  FormEncType,
  FormMethod,
  Router,
  RouterState,
} from './router';
import type { Params, To } from './types';

/** Registered route pattern from `+types/+register.d.ts` when present (DC-5). */
export type RegisteredRoutePattern = Register extends { routes: infer R }
  ? keyof R & string
  : string;

export type RouterDataExposureContext = {
  routeId: string;
  params: Params;
  pathname: string;
};

/** Controls which fields of `loaderData` / `actionData` may enter `agentState` (DC-2). */
export type RouterDataExposure =
  | boolean
  | readonly string[]
  | ((data: unknown, ctx: RouterDataExposureContext) => unknown);

export type RouteAgentActionSpec<
  S extends ParamSpec | undefined = ParamSpec | undefined,
> = {
  /** Tool name matching `^[a-zA-Z0-9_-]+$`. Prefixed with `${scopeId}__` when scoped. */
  name: string;
  description: string;
  /** HTTP-like form method (default `'POST'`). Non-GET methods default to `confirm: true`. */
  method?: FormMethod;
  encType?: FormEncType;
  /** Submission target; defaults to the matched route's `pathnameBase` (with `?index` for index routes). */
  action?:
    | To
    | ((
        args: Record<string, unknown>,
        ctx: { params: Params; pathname: string }
      ) => To);
  params?: S;
  /** Convert validated tool args into form data before submission. */
  toFormData?: (
    args: Record<string, unknown>
  ) => Record<string, string | string[]> | FormData;
  /**
   * Approval policy (DC-3, RQ-5): defaults to `true` for `POST`/`PUT`/`PATCH`/`DELETE`.
   * Pass `false` explicitly to skip confirmation on a mutating action.
   */
  confirm?: boolean | ActionConfirmHandler;
  /** Customize the JSON result returned to the agent after submission settles. */
  selectResult?: (state: RouterState, routeId: string) => unknown;
};

export type RouteAgentHandle = {
  title?: string;
  description?: string;
  /** Opt-in policy for exposing this route's `loaderData` (default `false`, DC-2). */
  exposeLoaderData?: RouterDataExposure;
  /** Opt-in policy for exposing this route's `actionData` (default `false`, DC-2). */
  exposeActionData?: RouterDataExposure;
  /** Expose validated `search` for this route (default `true`, DC-2). */
  exposeSearch?: boolean;
  /** Opt-in route actions registered while this route is actively matched (DC-3). */
  actions?: readonly RouteAgentActionSpec[];
};

export type RouterNavigateToolOptions = {
  name?: string;
  description?: string;
  /** Allow-list of route patterns the agent is permitted to navigate to (DC-5). */
  allowRoutes?: readonly RegisteredRoutePattern[];
  confirm?: boolean | ActionConfirmHandler;
};

export type ConnectRouterAgentOptions = {
  /** Namespace prefix for isolated/multi-router setups (`${scopeId}__...`, DC-4). */
  scopeId?: string;
  /** State key under `bridge.getState()` (default `'router'`). */
  stateName?: string;
  /** Semantic navigation tool config; `false` disables registration (DC-3). */
  navigate?: boolean | RouterNavigateToolOptions;
  /** Global opt-in actions registered for the connection's lifetime (DC-3). */
  actions?: readonly (RouteAgentActionSpec & { routeId?: string })[];
  /** Per-route `loaderData` exposure overrides keyed by route id (DC-2). */
  exposeLoaderData?: Record<string, RouterDataExposure>;
  /** Per-route `actionData` exposure overrides keyed by route id (DC-2). */
  exposeActionData?: Record<string, RouterDataExposure>;
  /** Expose validated search params across matched routes (default `true`). */
  exposeSearch?: boolean;
  /** Include introspected `availableRoutes` metadata in the snapshot (default `true`). */
  exposeRoutes?: boolean;
};

export type RouterAgentProps = ConnectRouterAgentOptions & {
  router?: Router;
  bridge?: AgentBridge;
};

export type RouterAgentConnection = {
  /** Unsubscribe from router and remove all registered state and tools (idempotent). */
  dispose: () => void;
  /** Force an immediate `state-changed` notification on the bridge. */
  sync: () => void;
};

export type RouterAgentMatchSummary = {
  id: string;
  pathname: string;
  params: Params;
  title?: string;
  description?: string;
};

export type RouterAgentRouteSummary = {
  id: string;
  path: string;
  title?: string;
  description?: string;
};

export type RouterAgentNavigationSnapshot =
  | { state: 'idle' }
  | {
      state: 'loading' | 'submitting';
      pathname: string;
      search: string;
      formMethod?: string;
      formAction?: string;
    };

export type RouterAgentSnapshot = {
  location: { pathname: string; search: string; hash: string };
  params: Params;
  navigation: RouterAgentNavigationSnapshot;
  matches: RouterAgentMatchSummary[];
  search: Record<string, unknown>;
  loaderData: Record<string, unknown>;
  actionData: Record<string, unknown>;
  errors: Record<string, unknown> | null;
  availableRoutes?: RouterAgentRouteSummary[];
};

const ownDesc = Object.getOwnPropertyDescriptor;
const hasOwn = Object.prototype.hasOwnProperty;
const VALID_NAME = /^[a-zA-Z0-9_-]+$/;
const CTRL_OR_BS = /[\x00-\x1f\x7f\\]/;
const UNSAFE_PROTO = /^(?:[a-zA-Z][a-zA-Z0-9+.-]*:|\/\/)/;
const BASE_ORIGIN = 'http://x';
const isObj = (v: unknown): v is Record<string, unknown> =>
  !!v && typeof v === 'object';

const defProp = (o: Record<string, unknown>, k: string, value: unknown) =>
  Object.defineProperty(o, k, {
    value,
    enumerable: true,
    writable: true,
    configurable: true,
  });

const ownProp = (o: object, k: PropertyKey): [boolean, unknown] => {
  const d = ownDesc(o, k);
  return d && 'value' in d ? [true, d.value] : [false, '[Accessor]'];
};

const protoProp = (o: object, k: string): [boolean, unknown] => {
  for (
    let cur: object | null = o, i = 0;
    cur && i < 8;
    i++, cur = Object.getPrototypeOf(cur)
  ) {
    if (ownDesc(cur, k)) return ownProp(cur, k);
  }
  return [false, undefined];
};

/** Helper to attach typed `handle.agent` metadata to a route module or object. */
export const defineRouteAgent = (
  agent: RouteAgentHandle
): { agent: RouteAgentHandle } => ({ agent });

const readHandle = (handle: unknown): RouteAgentHandle | undefined => {
  if (!isObj(handle)) return;
  const [ok, v] = ownProp(handle, 'agent');
  return ok && isObj(v) ? (v as RouteAgentHandle) : undefined;
};

const validName = (name: string): boolean => {
  if (VALID_NAME.test(name)) return true;
  console.warn(`[@lithent/router/agent] invalid name "${name}"`);
  return false;
};

const badTarget = (raw: string): never => {
  throw Error(`Unsafe target "${raw}"`);
};

const checkRaw = (raw: string): string => {
  const s = raw.trim();
  if (CTRL_OR_BS.test(raw) || UNSAFE_PROTO.test(s)) badTarget(raw);
  return s;
};

/** Validate and canonicalize an internal route target (H-1). */
const resolveTarget = (target: To, fromPathname: string) => {
  const cleaned: To =
    typeof target === 'string'
      ? checkRaw(target) || badTarget(target)
      : target.pathname !== undefined
        ? { ...target, pathname: checkRaw(target.pathname) }
        : target;
  const pathStr = createPath(resolvePath(cleaned, fromPathname));
  if (CTRL_OR_BS.test(pathStr) || UNSAFE_PROTO.test(pathStr)) badTarget(pathStr);
  let url: URL;
  try {
    url = new URL(pathStr, BASE_ORIGIN);
  } catch {
    return badTarget(pathStr);
  }
  if (
    url.origin !== BASE_ORIGIN ||
    url.pathname[0] !== '/' ||
    url.pathname[1] === '/'
  ) {
    badTarget(pathStr);
  }
  return { pathname: url.pathname, search: url.search, hash: url.hash };
};

/** Safe JSON-ready clone: bounded depth/size, zero getter/toJSON execution (DC-2). */
const sanitize = (value: unknown): unknown => {
  const seen = new WeakSet<object>();
  let left = 250;

  const visit = (v: unknown, depth: number): unknown => {
    const t = typeof v;
    if (v === null || t === 'boolean') return v;
    if (t === 'number') return Number.isFinite(v) ? v : String(v);
    if (t === 'string') {
      const s = v as string;
      return s.length > 512 ? s.slice(0, 512) + '…' : s;
    }
    if (t === 'bigint') return v + 'n';
    if (t === 'function') return '[Function]';
    if (t !== 'object') return null;
    const o = v as object;
    if (seen.has(o)) return '[Circular]';
    if (!depth) return '…';
    if (o instanceof Date) {
      return Number.isFinite(Date.prototype.getTime.call(o))
        ? Date.prototype.toISOString.call(o)
        : 'Invalid Date';
    }
    seen.add(o);
    if (Array.isArray(o)) {
      const arr: unknown[] = [];
      for (let i = 0; i < o.length; i++) {
        if (i >= 50 || --left < 0) {
          arr.push('… truncated');
          break;
        }
        if (!(i in o)) {
          arr.push(null);
          continue;
        }
        const [ok, val] = ownProp(o, i);
        arr.push(ok ? visit(val, depth - 1) : val);
      }
      seen.delete(o);
      return arr;
    }
    if (o instanceof Map || o instanceof Set) {
      const items: unknown[] = [];
      const isMap = o instanceof Map;
      let count = 0;
      for (const item of isMap
        ? Map.prototype.entries.call(o)
        : Set.prototype.values.call(o)) {
        if (++count > 50 || --left < 0) {
          items.push('… truncated');
          break;
        }
        items.push(visit(item, depth - 1));
      }
      seen.delete(o);
      return isMap ? { Map: items } : { Set: items };
    }
    const out: Record<string, unknown> = {};
    if (o instanceof Error) {
      const [nok, nv] = protoProp(o, 'name');
      out.name = nok && typeof nv === 'string' ? visit(nv, depth - 1) : 'Error';
      if (ownDesc(o, 'message')) {
        const [mok, mv] = ownProp(o, 'message');
        out.message = mok ? visit(mv, depth - 1) : mv;
      }
    }
    let count = 0;
    for (const k of Object.keys(o)) {
      if (++count > 50 || --left < 0) {
        out['…'] = 'truncated';
        break;
      }
      const [ok, val] = ownProp(o, k);
      defProp(out, k, ok ? visit(val, depth - 1) : val);
    }
    seen.delete(o);
    return out;
  };

  try {
    return visit(value, 6);
  } catch {
    return '[Unavailable]';
  }
};

const safeErrorMessage = (e: unknown): unknown => {
  if (e instanceof Error) {
    return ownDesc(e, 'message') ? ownProp(e, 'message')[1] : '';
  }
  try {
    return String(e);
  } catch {
    return '[Unavailable]';
  }
};

function addMeta<T extends object>(
  target: T,
  h?: RouteAgentHandle
): T & { title?: string; description?: string } {
  const out = target as T & { title?: string; description?: string };
  if (h?.title) out.title = h.title;
  if (h?.description) out.description = h.description;
  return out;
}

const expose = (
  policy: RouterDataExposure | undefined,
  raw: unknown,
  ctx: RouterDataExposureContext,
  dest: Record<string, unknown>,
  id: string
) => {
  if (!policy) return;
  if (policy === true) {
    dest[id] = sanitize(raw);
  } else if (typeof policy === 'function') {
    try {
      dest[id] = sanitize(policy(raw, ctx));
    } catch {
      dest[id] = '[Unavailable]';
    }
  } else if (isObj(raw) && !Array.isArray(raw)) {
    const out: Record<string, unknown> = {};
    for (const k of policy) {
      if (!hasOwn.call(raw, k)) continue;
      const [ok, val] = ownProp(raw, k);
      defProp(out, k, ok ? sanitize(val) : val);
    }
    dest[id] = out;
  }
};

const collectRoutes = (
  routes: DataRoute[],
  parent = '',
  out: RouterAgentRouteSummary[] = []
): RouterAgentRouteSummary[] => {
  for (const r of routes) {
    const path = r.index
      ? parent || '/'
      : r.path != null
        ? r.path[0] === '/'
          ? normalizePathname(r.path)
          : joinPaths([parent || '/', r.path])
        : parent;
    if (
      path &&
      (r.index ||
        (r.path != null && !r.children?.some(c => c.index)) ||
        !r.children?.length)
    ) {
      out.push(addMeta({ id: r.id, path }, readHandle(r.handle)));
    }
    if (r.children?.length) collectRoutes(r.children, path, out);
  }
  return out;
};

const buildSnapshot = (
  router: Router,
  opts: ConnectRouterAgentOptions
): RouterAgentSnapshot => {
  const { state } = router;
  const loc = appLocation(router, state.location);
  const nav = state.navigation;
  const matches: RouterAgentMatchSummary[] = [];
  const search: Record<string, unknown> = {};
  const loaderData: Record<string, unknown> = {};
  const actionData: Record<string, unknown> = {};

  for (const m of state.matches) {
    const id = m.route.id;
    const h = readHandle(m.route.handle);
    matches.push(
      addMeta({ id, pathname: m.pathname, params: { ...m.params } }, h)
    );
    if (
      opts.exposeSearch !== false &&
      h?.exposeSearch !== false &&
      hasOwn.call(state.searchData, id)
    ) {
      search[id] = sanitize(state.searchData[id]);
    }
    const ctx: RouterDataExposureContext = {
      routeId: id,
      params: m.params,
      pathname: m.pathname,
    };
    if (hasOwn.call(state.loaderData, id)) {
      expose(
        opts.exposeLoaderData?.[id] ?? h?.exposeLoaderData,
        state.loaderData[id],
        ctx,
        loaderData,
        id
      );
    }
    if (state.actionData && hasOwn.call(state.actionData, id)) {
      expose(
        opts.exposeActionData?.[id] ?? h?.exposeActionData,
        state.actionData[id],
        ctx,
        actionData,
        id
      );
    }
  }

  let errors: Record<string, unknown> | null = null;
  if (state.errors) {
    errors = {};
    for (const id of Object.keys(state.errors)) {
      const e = state.errors[id];
      try {
        if (isRouteErrorResponse(e)) {
          errors[id] = {
            status: e.status,
            statusText: sanitize(e.statusText),
          };
        } else {
          errors[id] = {
            message: sanitize(safeErrorMessage(e)),
          };
        }
      } catch {
        errors[id] = { message: '[Unavailable]' };
      }
    }
  }

  let navigation: RouterAgentNavigationSnapshot = { state: 'idle' };
  if (nav.state !== 'idle') {
    navigation = {
      state: nav.state,
      pathname: appLocation(router, nav.location).pathname,
      search: nav.location.search,
    };
    if (nav.formMethod) navigation.formMethod = nav.formMethod;
    if (nav.formAction) navigation.formAction = nav.formAction;
  }

  const snapshot: RouterAgentSnapshot = {
    location: { pathname: loc.pathname, search: loc.search, hash: loc.hash },
    params: { ...paramsOf(state) },
    navigation,
    matches,
    search,
    loaderData,
    actionData,
    errors,
  };
  if (opts.exposeRoutes !== false) {
    snapshot.availableRoutes = collectRoutes(router.routes);
  }
  return snapshot;
};

const toPayload = (args: Record<string, unknown>) => {
  const out: Record<string, string | string[]> = {};
  for (const k of Object.keys(args)) {
    const v = args[k];
    if (v == null) continue;
    out[k] = Array.isArray(v)
      ? v.map(x => (isObj(x) ? JSON.stringify(x) : String(x)))
      : isObj(v)
        ? JSON.stringify(v)
        : String(v);
  }
  return out;
};

/** Observe `router.dispose()` without touching `router.ts` (0B impact on `ROUTER_TYPICAL`). */
const disposeHooks = /*#__PURE__*/ new WeakMap<
  Router,
  { orig: () => void; wrap: () => void; cbs: Set<() => void> }
>();

const onDispose = (router: Router, cb: () => void): (() => void) => {
  let e = disposeHooks.get(router);
  if (!e) {
    const orig = router.dispose;
    const cbs = new Set<() => void>();
    const wrap = () => {
      const list = Array.from(cbs);
      cbs.clear();
      disposeHooks.delete(router);
      if (router.dispose === wrap) router.dispose = orig;
      list.forEach(fn => fn());
      return orig.call(router);
    };
    e = { orig, wrap, cbs };
    disposeHooks.set(router, e);
    router.dispose = wrap;
  }
  e.cbs.add(cb);
  return () => {
    const cur = disposeHooks.get(router);
    if (!cur) return;
    cur.cbs.delete(cb);
    if (!cur.cbs.size) {
      disposeHooks.delete(router);
      if (router.dispose === cur.wrap) router.dispose = cur.orig;
    }
  };
};

/**
 * Connect a `@lithent/router` instance to a `lithent/agent` `AgentBridge`
 * (docs/agent-router RQ-1..RQ-6).
 */
export const connectRouterAgent = (
  router: Router,
  bridge: AgentBridge = defaultAgentBridge,
  options: ConnectRouterAgentOptions = {}
): RouterAgentConnection => {
  const scopeId = options.scopeId;
  if (scopeId && !validName(scopeId)) {
    return { dispose: () => {}, sync: () => {} };
  }

  const stateName = options.stateName || 'router';
  const fullState = scopeId ? `${scopeId}__${stateName}` : stateName;
  let disposed = false;

  const snap = () => buildSnapshot(router, options);
  const curPath = () => appLocation(router, router.state.location).pathname;
  const baseResult = (next: RouterAgentSnapshot) => ({
    location: next.location,
    params: next.params,
    errors: next.errors,
  });
  const stopState = registerAgentState(
    bridge,
    stateName,
    snap,
    scopeId ? { scopeId } : undefined
  );
  const statics: (() => void)[] = [];
  const active = new Map<
    string,
    { spec: RouteAgentActionSpec; stop: () => void }
  >();

  const addAction = (
    spec: RouteAgentActionSpec,
    routeId?: string,
    requireActive = false,
    expectedBase?: string
  ) => {
    if (!validName(spec.name)) return;
    const method = (spec.method || 'POST').toUpperCase() as Uppercase<FormMethod>;
    const mut = method !== 'GET';
    let stale = false;
    const toolOpts: Record<string, unknown> = {
      name: spec.name,
      description: spec.description,
      confirm: spec.confirm !== undefined ? spec.confirm : mut,
      run: async (args: Record<string, unknown> = {}) => {
        if (disposed) throw Error('Router agent disposed.');
        const match: DataRouteMatch | undefined = routeId
          ? router.state.matches.find(m => m.route.id === routeId)
          : undefined;
        if (
          stale ||
          (requireActive &&
            routeId &&
            (!match ||
              (expectedBase !== undefined &&
                match.pathnameBase !== expectedBase)))
        ) {
          throw Error(`Route "${routeId || spec.name}" is no longer active.`);
        }
        const fromPath = match ? match.pathname : curPath();
        const target =
          typeof spec.action === 'function'
            ? spec.action(args, {
                params: match ? match.params : paramsOf(router.state),
                pathname: fromPath,
              })
            : spec.action !== undefined
              ? spec.action
              : match
                ? match.route.index && mut
                  ? { pathname: match.pathnameBase || '/', search: '?index' }
                  : match.pathnameBase || '/'
                : undefined;
        const checkedAction =
          target !== undefined
            ? createPath(resolveTarget(target, fromPath))
            : undefined;

        await submit(
          router,
          spec.toFormData ? spec.toFormData(args) : toPayload(args),
          { method, action: checkedAction, encType: spec.encType }
        );

        const next = snap();
        if (spec.selectResult) {
          return sanitize(spec.selectResult(router.state, routeId || ''));
        }
        const out: Record<string, unknown> = baseResult(next);
        if (routeId && hasOwn.call(next.actionData, routeId)) {
          out.actionData = next.actionData[routeId];
        }
        return out;
      },
    };
    if (spec.params) toolOpts.params = spec.params;
    if (scopeId) toolOpts.scopeId = scopeId;
    const unreg = registerAgentTool(
      bridge,
      toolOpts as Parameters<typeof registerAgentTool>[1]
    );
    return () => {
      stale = true;
      unreg();
    };
  };

  if (options.navigate !== false) {
    const navOpt = typeof options.navigate === 'object' ? options.navigate : {};
    const navName = navOpt.name || 'router_navigate';
    if (validName(navName)) {
      const allowed = navOpt.allowRoutes;
      const list = (
        allowed ||
        collectRoutes(router.routes).map(r =>
          r.title ? `${r.path} (${r.title})` : r.path
        )
      ).join(', ');
      const navTool: Record<string, unknown> = {
        name: navName,
        description:
          navOpt.description ||
          (list ? `Navigate to a route. Routes: ${list}` : 'Navigate to a route.'),
        params: {
          to: { type: String, required: true, description: 'Internal route path' },
          replace: { type: Boolean, description: 'Replace history entry' },
        },
        run: async ({ to, replace }: { to: string; replace?: boolean }) => {
          if (disposed) throw Error('Router agent disposed.');
          const resolved = resolveTarget(to, curPath());
          if (allowed && !allowed.some(p => matchPath(p, resolved.pathname))) {
            throw Error(`Navigation to "${resolved.pathname}" not allowed.`);
          }
          await router.navigate(createPath(resolved), { replace: !!replace });
          return baseResult(snap());
        },
      };
      if (scopeId) navTool.scopeId = scopeId;
      if (navOpt.confirm !== undefined) navTool.confirm = navOpt.confirm;
      statics.push(
        registerAgentTool(
          bridge,
          navTool as Parameters<typeof registerAgentTool>[1]
        )
      );
    }
  }

  options.actions?.forEach(spec => {
    const stop = addAction(spec, spec.routeId);
    if (stop) statics.push(stop);
  });

  const syncActions = () => {
    if (disposed) return;
    const next = new Map<
      string,
      { routeId: string; pathnameBase: string; spec: RouteAgentActionSpec }
    >();
    for (const m of router.state.matches) {
      for (const spec of readHandle(m.route.handle)?.actions || []) {
        next.set(`${m.route.id}\0${m.pathnameBase}\0${spec.name}`, {
          routeId: m.route.id,
          pathnameBase: m.pathnameBase,
          spec,
        });
      }
    }
    for (const [k, entry] of active) {
      if (next.get(k)?.spec !== entry.spec) {
        active.delete(k);
        entry.stop();
      }
    }
    for (const [k, { routeId, pathnameBase, spec }] of next) {
      if (active.has(k)) continue;
      const stop = addAction(spec, routeId, true, pathnameBase);
      if (stop) active.set(k, { spec, stop });
    }
  };

  syncActions();
  let lastJson = JSON.stringify(snap());

  const notify = (force = false) => {
    if (disposed) return;
    const json = JSON.stringify(snap());
    if (force || json !== lastJson) {
      lastJson = json;
      bridge.notifyStateChange(fullState);
    }
  };

  const unsub = router.subscribe(() => {
    syncActions();
    notify();
  });

  const dispose = () => {
    if (disposed) return;
    disposed = true;
    unhook();
    unsub();
    active.forEach(e => e.stop());
    active.clear();
    statics.forEach(fn => fn());
    statics.length = 0;
    stopState();
  };

  const unhook = onDispose(router, dispose);

  return {
    dispose,
    sync: () => {
      syncActions();
      notify(true);
    },
  };
};

const OPT_KEYS = [
  'router',
  'bridge',
  'scopeId',
  'stateName',
  'navigate',
  'actions',
  'exposeLoaderData',
  'exposeActionData',
  'exposeSearch',
  'exposeRoutes',
] as const;

/**
 * Declarative wrapper around `connectRouterAgent`. Resolves the nearest
 * `RouterProvider` and `AgentScope` when omitted. Renders nothing during SSR.
 */
export const RouterAgent = /*#__PURE__*/ mount<RouterAgentProps>(
  (_renew, props) => {
    const key = getComponentKey() as CompKey;
    const context = currentContext();
    const scopeBridge = useAgentBridge();
    let conn: RouterAgentConnection | undefined;

    const attach = () => {
      conn?.dispose();
      conn = undefined;
      const router = props.router ?? context?.router ?? componentRouter(key);
      if (!router) return;
      conn = connectRouterAgent(router, props.bridge ?? scopeBridge, props);
    };

    updateCallback(
      () => attach,
      () => OPT_KEYS.map(k => props[k])
    );

    mountCallback(() => {
      attach();
      return () => {
        conn?.dispose();
        conn = undefined;
      };
    });

    return () => Fragment({});
  }
);
