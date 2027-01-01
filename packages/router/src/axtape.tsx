import * as lithentCore from 'lithent';
import {
  Fragment,
  componentMap,
  getComponentKey,
  mount,
  mountCallback,
  nextTick,
  updateCallback,
} from 'lithent';
import type { CompKey, ComponentInfo } from 'lithent';
import { useAgentBridge } from 'lithent/agent';
import type { AgentBridge, ToolCallResult } from 'lithent/agent';
import { inspectBlockers } from './blocker';
import {
  Link,
  NavLink,
  Outlet,
  RouterProvider,
  componentRouter,
} from './components';
import { currentContext } from './context';
import { RouterAgent } from './agent';
import { RouterDevtools } from './devtools';
import { inspectFetchers } from './fetcher';
import { Form } from './form';
import { Links, Meta } from './head';
import type { Location } from './history';
import { createPath } from './path';
import { routerInternals } from './router';
import type { Router, RouterInternals } from './router';
import { Scripts } from './scripts';
import { ScrollRestoration } from './scroll';

export interface LithentRenewRecord {
  /**
   * In ms, on the clock of the events in the axtape tape. Without axtape on the
   * page, it counts from the connection of this adapter.
   */
  t: number;
  component: string;
  reason: string;
}

export interface LithentFetcherBrief {
  key: string;
  state: string;
  formAction?: string;
}

export interface LithentBlockerBrief {
  state: string;
  destination?: string;
}

export interface LithentStablePending {
  navigationState?: string;
  fetchers?: LithentFetcherBrief[];
  blockers?: LithentBlockerBrief[];
  viewTransitionActive?: boolean;
  concurrentPending?: boolean;
}

export interface LithentStableResult {
  settled: boolean;
  blocked?: boolean;
  reason?: string;
  pending?: LithentStablePending;
}

export interface LithentAgentStateDiff {
  added: string[];
  removed: string[];
  changed: Record<string, { before: unknown; after: unknown }>;
}

export interface LithentRouterTurnSnapshot {
  before: string;
  after: string;
  navigated: boolean;
  navigationState: string;
  blockerIntercepted: boolean;
  blockers: LithentBlockerBrief[];
  inFlightFetchers: LithentFetcherBrief[];
  viewTransitionActive: boolean;
  actionData: Record<string, unknown> | null;
  errors: Record<string, unknown> | null;
}

export interface LithentTurnTrace {
  tool?: {
    name: string;
    ok: boolean;
    value?: unknown;
    error?: unknown;
  };
  durationMs: number;
  settled: boolean;
  blocked?: boolean;
  reason?: string;
  pending?: LithentStablePending;
  router?: LithentRouterTurnSnapshot;
  agentStateDiff?: LithentAgentStateDiff;
  renews: LithentRenewRecord[];
}

export interface LithentAdapterTraceSnapshot {
  recentRenews: LithentRenewRecord[];
  pendingConcurrent: boolean;
  router?: {
    location: string;
    navigationState: string;
    inFlightFetchers: LithentFetcherBrief[];
    blockers: LithentBlockerBrief[];
    viewTransitionActive: boolean;
  };
  lastTurnTrace?: LithentTurnTrace;
}

/** Structural match to `@axtape/core`'s `AxTapeAdapter` without requiring a runtime dep on `@axtape/core`. */
export interface LithentAxtapeAdapter {
  name: 'lithent';
  waitForStable: (timeoutMs?: number) => Promise<LithentStableResult>;
  captureTurnTrace: () => LithentAdapterTraceSnapshot;
}

export interface LithentAxtapeOptions {
  router?: Router;
  bridge?: AgentBridge;
  /** Auto-register into `window.__AXTAPE__.registerAdapter()` when present (default: true). */
  autoRegister?: boolean;
  /** Expose active dev handle on `window.__LITHENT_AXTAPE__` for `#179` MCP bridge (default: true). */
  exposeGlobalHandle?: boolean;
  /** Automatically trace component `renew()` calls via `componentMap` (default: true). */
  traceRenews?: boolean;
  /** Default settle timeout for `waitForStable()` in ms (default: 2000). */
  defaultTimeoutMs?: number;
  /** Max renew records retained in ring buffer (default: 60). */
  maxRenews?: number;
  /** Refuse mutating semantic actions when true (default: false). */
  readOnly?: boolean;
  /** Internal test escape hatch for verifying prod guard behavior (default: false). */
  allowInProd?: boolean;
}

export interface CallSemanticActionOptions {
  timeoutMs?: number;
  readOnly?: boolean;
}

export interface LithentAxtapeConnection {
  readonly active: boolean;
  readonly adapter: LithentAxtapeAdapter;
  readonly router?: Router;
  readonly bridge?: AgentBridge;
  waitForStable: (timeoutMs?: number) => Promise<LithentStableResult>;
  callSemanticAction: (
    name: string,
    args?: Record<string, unknown>,
    options?: CallSemanticActionOptions
  ) => Promise<{ result: ToolCallResult; trace: LithentTurnTrace }>;
  getLatestTrace: () => LithentTurnTrace | null;
  clear: () => void;
  dispose: () => void;
}

export type LithentAxtapeProps = LithentAxtapeOptions;

interface WindowWithAxtape {
  __AXTAPE__?: {
    registerAdapter?: (adapter: LithentAxtapeAdapter) => () => void;
    /** `startTime` is the zero of the `t` of every event in a tape. */
    observer?: { startTime?: number };
  };
  __LITHENT_AXTAPE__?: LithentAxtapeConnection;
}

type ConcurrentExports = {
  whenIdle?: () => Promise<void>;
  hasPending?: () => boolean;
};

const concurrentCore = lithentCore as unknown as ConcurrentExports;

const isProductionEnv = (): boolean => {
  try {
    return process.env.NODE_ENV === 'production';
  } catch {
    return false;
  }
};

/** Circular-, BigInt-, non-finite-, Error-, and throwing-getter-safe sanitizer for trace payloads. */
const safeSnapshot = (value: unknown, maxDepth = 6): unknown => {
  const seen = new WeakSet<object>();
  let remaining = 120;

  const visit = (v: unknown, depth: number): unknown => {
    if (v === null || v === undefined) return v;
    if (typeof v === 'string') {
      return v.length > 512 ? `${v.slice(0, 512)}…` : v;
    }
    if (typeof v === 'number') return Number.isFinite(v) ? v : String(v);
    if (typeof v === 'boolean') return v;
    if (typeof v === 'bigint') return `${v}n`;
    if (typeof v === 'function') return '[Function]';
    if (typeof v === 'symbol') return String(v);
    if (typeof v !== 'object') return String(v);
    if (seen.has(v)) return '[Circular]';
    if (depth <= 0) return '…';
    if (v instanceof Date) {
      const ms = Date.prototype.getTime.call(v);
      return Number.isFinite(ms)
        ? Date.prototype.toISOString.call(v)
        : 'Invalid Date';
    }
    seen.add(v);
    if (Array.isArray(v)) {
      const arr: unknown[] = [];
      for (let i = 0; i < v.length; i++) {
        if (--remaining < 0) {
          arr.push('…');
          break;
        }
        try {
          const desc = Object.getOwnPropertyDescriptor(v, i);
          arr.push(
            desc && 'value' in desc
              ? visit(desc.value, depth - 1)
              : '[Accessor]'
          );
        } catch {
          arr.push('[Unavailable]');
        }
      }
      seen.delete(v);
      return arr;
    }
    const out: Record<string, unknown> = {};
    if (v instanceof Error) {
      const nameDesc = Object.getOwnPropertyDescriptor(v, 'name');
      const protoNameDesc = Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(v) || {},
        'name'
      );
      const msgDesc = Object.getOwnPropertyDescriptor(v, 'message');
      out.name =
        nameDesc && 'value' in nameDesc
          ? String(nameDesc.value)
          : protoNameDesc && 'value' in protoNameDesc
            ? String(protoNameDesc.value)
            : 'Error';
      if (msgDesc && 'value' in msgDesc) {
        out.message = visit(msgDesc.value, depth - 1);
      }
    }
    let keys: string[] = [];
    try {
      keys = Object.keys(v);
    } catch {
      seen.delete(v);
      return '[Unavailable]';
    }
    for (const key of keys) {
      if (--remaining < 0) {
        out['…'] = 'truncated';
        break;
      }
      try {
        const desc = Object.getOwnPropertyDescriptor(v, key);
        out[key] =
          desc && 'value' in desc ? visit(desc.value, depth - 1) : '[Accessor]';
      } catch {
        out[key] = '[Unavailable]';
      }
    }
    seen.delete(v);
    return out;
  };

  try {
    return visit(value, maxDepth);
  } catch {
    return '[Unavailable]';
  }
};

const safeJsonOfSnapshot = (snap: unknown): string => {
  try {
    return JSON.stringify(snap) ?? 'null';
  } catch {
    return '"[Unserializable]"';
  }
};

const safeOwnValue = (obj: Record<string, unknown>, key: string): unknown => {
  try {
    const desc = Object.getOwnPropertyDescriptor(obj, key);
    return desc && 'value' in desc ? desc.value : '[Accessor]';
  } catch {
    return '[Unavailable]';
  }
};

const diffAgentState = (
  before: Record<string, unknown>,
  after: Record<string, unknown>
): LithentAgentStateDiff => {
  const added: string[] = [];
  const removed: string[] = [];
  const changed: Record<string, { before: unknown; after: unknown }> = {};

  let beforeKeys: string[] = [];
  let afterKeys: string[] = [];
  try {
    beforeKeys = Object.keys(before);
  } catch {
    beforeKeys = [];
  }
  try {
    afterKeys = Object.keys(after);
  } catch {
    afterKeys = [];
  }

  for (const key of afterKeys) {
    if (!Object.prototype.hasOwnProperty.call(before, key)) {
      added.push(key);
    } else {
      const beforeSnap = safeSnapshot(safeOwnValue(before, key));
      const afterSnap = safeSnapshot(safeOwnValue(after, key));
      if (safeJsonOfSnapshot(beforeSnap) !== safeJsonOfSnapshot(afterSnap)) {
        changed[key] = { before: beforeSnap, after: afterSnap };
      }
    }
  }
  for (const key of beforeKeys) {
    if (!Object.prototype.hasOwnProperty.call(after, key)) {
      removed.push(key);
    }
  }

  return { added, removed, changed };
};

// ---------------------------------------------------------------------------
// Reference-counted, core-untouched automatic `renew()` tracer via componentMap
// ---------------------------------------------------------------------------

type RenewListener = (component: string, reason: string) => void;

interface ActionToken {
  label: string;
}

const renewListeners = new Set<RenewListener>();
const reasonProviders = new Set<() => string | undefined>();
const activeActionStack: ActionToken[] = [];
const instrumentedInfos = new WeakSet<ComponentInfo>();
let componentMapPatched = false;
let prevSetDescriptor: PropertyDescriptor | undefined;
let prevGetDescriptor: PropertyDescriptor | undefined;

// Files of lithent, its helpers and the router: installed (Vite bundles them
// into node_modules/.vite), or the builds of this repository.
const LIBRARY_FILE =
  /\/node_modules\/|\/dist\/lithent\w*\.|\/packages\/router\/dist\//;

/**
 * The code of the app that asked for the redraw: `onInput (/src/cart.tsx)`, or
 * the file alone when the function has no name. The stack begins below
 * `above`, for browsers keep only its first ten frames.
 */
const findCaller = (above: Function): string => {
  const { captureStackTrace } = Error as {
    captureStackTrace?: (target: object, above: Function) => void;
  };
  const caller: { stack?: string } = captureStackTrace ? {} : new Error();
  captureStackTrace?.(caller, above);

  // The first frame is the core, which calls `above`.
  let core: string | undefined;
  for (const line of (caller.stack ?? '').split('\n')) {
    const frame = /^\s*at (?:async )?(?:(.+) \()?(.+):\d+:\d+\)?$/.exec(line);
    if (!frame) continue;
    const file = frame[2]!.replace(/^[\w-]+:\/\/[^/]*|\?.*$/g, '');
    core ??= file;
    if (file === core || LIBRARY_FILE.test(file)) continue;
    const name = (frame[1] ?? '')
      .replace(/^Object\.| \[as .+\]$/g, '')
      .replace(/^.*<anonymous>$/, '');
    return name ? `${name} (${file})` : file;
  }
  return 'renew()';
};

const resolveRenewReason = (above: Function): string => {
  if (activeActionStack.length > 0) {
    return activeActionStack[activeActionStack.length - 1]!.label;
  }
  for (const provide of reasonProviders) {
    const r = provide();
    if (r) return r;
  }
  return findCaller(above);
};

// The build leaves these without a name.
const routerComponents = new Map<unknown, string>([
  [RouterProvider, 'RouterProvider'],
  [Outlet, 'Outlet'],
  [Link, 'Link'],
  [NavLink, 'NavLink'],
  [Form, 'Form'],
  [Meta, 'Meta'],
  [Links, 'Links'],
  [Scripts, 'Scripts'],
  [ScrollRestoration, 'ScrollRestoration'],
  [RouterAgent, 'RouterAgent'],
  [RouterDevtools, 'RouterDevtools'],
]);

const resolvedNames = new WeakMap<ComponentInfo, string>();

const isSafeMountThunk = (ctor: Function): boolean => {
  try {
    const src = Function.prototype.toString.call(ctor).trim();
    // `mount(fn)` and `lmount(fn)` produce tiny thunks `(_p, _c) => fn` or
    // `(_p, _c) => { lmountComponentSet.add(fn); return fn; }` with no DOM/JSX work.
    if (src.length > 140) return false;
    if (
      /\b(?:h|jsx|jsxs|createElement|render|fetch|document|window|new\s)\b/.test(
        src
      )
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
};

const resolveComponentName = (info: ComponentInfo): string => {
  const cached = resolvedNames.get(info);
  if (cached) return cached;

  const ctor = info.ctor ?? (info.vd?.value?.ctor as ComponentInfo['ctor']);
  let name =
    routerComponents.get(ctor) ||
    (ctor as { displayName?: string; name?: string } | undefined)
      ?.displayName ||
    ctor?.name ||
    '';

  if (!name && typeof ctor === 'function' && isSafeMountThunk(ctor)) {
    try {
      const inner = ctor({}, []);
      if (typeof inner === 'function') {
        name =
          (inner as { displayName?: string; name?: string }).displayName ||
          inner.name ||
          '';
      }
    } catch {
      // ignore custom tag functions that expect specific props
    }
  }

  const finalName = name || 'Anonymous';
  resolvedNames.set(info, finalName);
  return finalName;
};

const emitRenew = (info: ComponentInfo, above: Function) => {
  if (renewListeners.size === 0) return;
  const name = resolveComponentName(info);
  const reason = resolveRenewReason(above);
  for (const listener of renewListeners) {
    try {
      listener(name, reason);
    } catch {
      // isolate listener errors
    }
  }
};

const instrumentComponentInfo = (info: ComponentInfo) => {
  if (!info || typeof info !== 'object' || instrumentedInfos.has(info)) return;
  instrumentedInfos.add(info);

  const wrapUp = (fn: () => void): (() => void) => {
    if (typeof fn !== 'function') return fn;
    return function wrappedRenewUp(this: unknown) {
      emitRenew(info, wrappedRenewUp);
      return fn.call(this);
    };
  };

  let wrappedUp = wrapUp(info.up);
  Object.defineProperty(info, 'up', {
    configurable: true,
    enumerable: true,
    get() {
      return wrappedUp;
    },
    set(nextFn: () => void) {
      wrappedUp = wrapUp(nextFn);
    },
  });
};

const retainRenewTracer = (listener: RenewListener): (() => void) => {
  renewListeners.add(listener);
  if (!componentMapPatched) {
    prevSetDescriptor = Object.getOwnPropertyDescriptor(componentMap, 'set');
    prevGetDescriptor = Object.getOwnPropertyDescriptor(componentMap, 'get');
    const origSet = componentMap.set;
    const origGet = componentMap.get;

    Object.defineProperty(componentMap, 'set', {
      configurable: true,
      writable: true,
      value(compKey: CompKey, info: ComponentInfo) {
        instrumentComponentInfo(info);
        return origSet.call(this, compKey, info);
      },
    });
    // Also lazily instrument already-mounted components on `componentMap.get`
    // so `<LithentAxtape />` (mounted in `mountCallback`) and post-render
    // `connectLithentAxtape()` capture initial-tree `renew()` calls too.
    Object.defineProperty(componentMap, 'get', {
      configurable: true,
      writable: true,
      value(compKey: CompKey) {
        const info = origGet.call(this, compKey);
        if (info) instrumentComponentInfo(info);
        return info;
      },
    });
    componentMapPatched = true;
  }

  let released = false;
  return () => {
    if (released) return;
    released = true;
    renewListeners.delete(listener);
    if (renewListeners.size === 0 && componentMapPatched) {
      if (prevSetDescriptor) {
        Object.defineProperty(componentMap, 'set', prevSetDescriptor);
      } else {
        delete (componentMap as unknown as { set?: unknown }).set;
      }
      if (prevGetDescriptor) {
        Object.defineProperty(componentMap, 'get', prevGetDescriptor);
      } else {
        delete (componentMap as unknown as { get?: unknown }).get;
      }
      prevSetDescriptor = undefined;
      prevGetDescriptor = undefined;
      componentMapPatched = false;
    }
  };
};

// ---------------------------------------------------------------------------
// Reference-counted router dispose observer (works regardless of NODE_ENV)
// ---------------------------------------------------------------------------

interface RouterDisposeHook {
  listeners: Set<() => void>;
  disposed: boolean;
  restore: () => void;
}

const disposedRouters = new WeakSet<Router>();
const routerDisposeHooks = new WeakMap<Router, RouterDisposeHook>();

const isRouterDisposed = (router: Router): boolean =>
  disposedRouters.has(router) ||
  Boolean(routerInternals.get(router)?.inspect?.disposed());

const retainRouterDisposeObserver = (
  router: Router,
  onDispose: () => void
): (() => void) => {
  if (isRouterDisposed(router)) return () => {};

  let hook = routerDisposeHooks.get(router);
  if (!hook) {
    const origDispose = router.dispose;
    const listeners = new Set<() => void>();
    const created: RouterDisposeHook = {
      listeners,
      disposed: false,
      restore: () => {
        if (!created.disposed && router.dispose === wrappedDispose) {
          router.dispose = origDispose;
        }
        routerDisposeHooks.delete(router);
      },
    };
    const wrappedDispose = () => {
      if (!created.disposed) {
        created.disposed = true;
        disposedRouters.add(router);
        for (const fn of Array.from(listeners)) {
          try {
            fn();
          } catch {
            // isolate dispose listener errors
          }
        }
        listeners.clear();
        routerDisposeHooks.delete(router);
      }
      origDispose.call(router);
    };
    router.dispose = wrappedDispose;
    routerDisposeHooks.set(router, created);
    hook = created;
  }

  hook.listeners.add(onDispose);
  let released = false;
  return () => {
    if (released) return;
    released = true;
    hook.listeners.delete(onDispose);
    if (hook.listeners.size === 0 && !hook.disposed) {
      hook.restore();
    }
  };
};

// ---------------------------------------------------------------------------
// Reference-counted ViewTransition observer via routerInternals.v chaining
// ---------------------------------------------------------------------------

interface ViewTransitionTracker {
  activeLocation: Location | null;
  subscribers: Set<() => void>;
  refCount: number;
  restore: () => void;
}

const vtTrackers = new WeakMap<Router, ViewTransitionTracker>();

const retainViewTransitionTracker = (
  router: Router,
  onChange: () => void
): { isActive: () => boolean; reset: () => void; release: () => void } => {
  const internals = routerInternals.get(router);
  if (!internals) {
    return { isActive: () => false, reset: () => {}, release: () => {} };
  }

  let tracker = vtTrackers.get(router);
  if (!tracker) {
    let upstream: RouterInternals['v'] = internals.v;
    const subscribers = new Set<() => void>();
    const created: ViewTransitionTracker = {
      activeLocation: null,
      subscribers,
      refCount: 0,
      restore: () => {
        Object.defineProperty(internals, 'v', {
          configurable: true,
          enumerable: true,
          writable: true,
          value: upstream,
        });
        vtTrackers.delete(router);
      },
    };

    const chained = (loc: Location | null) => {
      created.activeLocation = loc;
      try {
        upstream?.(loc);
      } finally {
        created.subscribers.forEach(fn => {
          try {
            fn();
          } catch {
            // ignore
          }
        });
      }
    };

    Object.defineProperty(internals, 'v', {
      configurable: true,
      enumerable: true,
      get() {
        return chained;
      },
      set(nextHandler: RouterInternals['v']) {
        upstream = nextHandler === chained ? upstream : nextHandler;
      },
    });

    vtTrackers.set(router, created);
    tracker = created;
  }

  tracker.refCount += 1;
  tracker.subscribers.add(onChange);

  let released = false;
  return {
    isActive: () =>
      Boolean(
        !isRouterDisposed(router) && tracker && tracker.activeLocation !== null
      ),
    reset: () => {
      if (tracker) tracker.activeLocation = null;
    },
    release: () => {
      if (released) return;
      released = true;
      tracker.subscribers.delete(onChange);
      tracker.refCount -= 1;
      if (tracker.refCount <= 0) {
        tracker.restore();
      }
    },
  };
};

// ---------------------------------------------------------------------------
// Global handle stack (restores prior active connection on out-of-order dispose)
// ---------------------------------------------------------------------------

const globalHandleStack: LithentAxtapeConnection[] = [];

const syncGlobalHandle = () => {
  if (typeof window === 'undefined') return;
  const win = window as unknown as WindowWithAxtape;
  if (globalHandleStack.length > 0) {
    win.__LITHENT_AXTAPE__ = globalHandleStack[globalHandleStack.length - 1];
  } else {
    delete win.__LITHENT_AXTAPE__;
  }
};

// ---------------------------------------------------------------------------
// Router inspection helpers
// ---------------------------------------------------------------------------

const readInFlightFetchers = (router: Router): LithentFetcherBrief[] =>
  inspectFetchers(router)
    .filter(f => f.state !== 'idle')
    .map(f => ({
      key: f.key,
      state: f.state,
      ...(f.formAction ? { formAction: f.formAction } : {}),
    }));

const readBlockers = (router: Router): LithentBlockerBrief[] =>
  inspectBlockers(router)
    .filter(b => b.state !== 'unblocked')
    .map(b => ({
      state: b.state,
      ...(b.destination ? { destination: b.destination } : {}),
    }));

const blockedSignature = (blockers: LithentBlockerBrief[]): string[] =>
  blockers
    .filter(b => b.state === 'blocked')
    .map(b => b.destination ?? '')
    .sort();

const hasNewlyBlockedEntry = (before: string[], after: string[]): boolean => {
  if (after.length === 0) return false;
  if (after.length > before.length) return true;
  // Detect a destination change (e.g., blocked on a different target than before)
  for (let i = 0; i < after.length; i++) {
    if (after[i] !== before[i]) return true;
  }
  return false;
};

const flushScrollRestoration = async (): Promise<void> => {
  await nextTick();
  // ScrollRestoration schedules apply() in Promise.resolve().then(...) inside updateCallback
  await Promise.resolve();
  await Promise.resolve();
};

const createNoopConnection = (
  options: LithentAxtapeOptions
): LithentAxtapeConnection => {
  const adapter: LithentAxtapeAdapter = {
    name: 'lithent',
    waitForStable: async () => ({ settled: true }),
    captureTurnTrace: () => ({
      recentRenews: [],
      pendingConcurrent: false,
    }),
  };
  return {
    active: false,
    adapter,
    router: options.router,
    bridge: options.bridge,
    waitForStable: adapter.waitForStable,
    callSemanticAction: async () => ({
      result: {
        ok: false,
        error: {
          code: 'REJECTED',
          message: '@lithent/router/axtape is disabled in production.',
        },
      },
      trace: { durationMs: 0, settled: true, renews: [] },
    }),
    getLatestTrace: () => null,
    clear: () => {},
    dispose: () => {},
  };
};

/**
 * Automatically wires Lithent (`nextTick`, `lithent-concurrent` `whenIdle`/`hasPending`,
 * zero-touch `componentMap` `renew()` tracing), `@lithent/router` (navigation, fetchers,
 * blockers, view transitions, `ScrollRestoration`), and `lithent/agent` causal turn traces
 * into `@axtape/core`.
 *
 * Strictly dev-only: returns a no-op connection when `NODE_ENV === 'production'`.
 */
export const connectLithentAxtape = (
  options: LithentAxtapeOptions = {}
): LithentAxtapeConnection => {
  if (isProductionEnv() && !options.allowInProd) {
    return createNoopConnection(options);
  }

  const { router, bridge } = options;
  const defaultTimeoutMs = options.defaultTimeoutMs ?? 2000;
  const maxRenews = Math.max(1, options.maxRenews ?? 60);
  const defaultReadOnly = Boolean(options.readOnly);
  let startTs = Date.now();

  let renews: LithentRenewRecord[] = [];
  let totalRenewCount = 0;
  let lastTurnTrace: LithentTurnTrace | null = null;
  let disposed = false;

  /**
   * Counts from the start of the tape once axtape is there, also in the records
   * from before: axtape can load later than the app. It makes new records, as a
   * tape that was handed out keeps its times.
   */
  const moveToTapeClock = () => {
    if (typeof window === 'undefined') return;
    const { observer } =
      (window as unknown as WindowWithAxtape).__AXTAPE__ ?? {};
    const time = observer?.startTime ?? startTs;
    if (time === startTs) return;
    const shift = startTs - time;
    const move = (renew: LithentRenewRecord) => ({
      ...renew,
      t: renew.t + shift,
    });
    renews = renews.map(move);
    if (lastTurnTrace)
      lastTurnTrace = {
        ...lastTurnTrace,
        renews: lastTurnTrace.renews.map(move),
      };
    startTs = time;
  };

  const pushRenew = (component: string, reason: string) => {
    moveToTapeClock();
    totalRenewCount += 1;
    if (renews.length >= maxRenews) renews.shift();
    renews.push({ t: Date.now() - startTs, component, reason });
  };

  const releaseRenew =
    options.traceRenews !== false ? retainRenewTracer(pushRenew) : () => {};

  const routerReasonProvider = (): string | undefined => {
    if (!router || isRouterDisposed(router)) return undefined;
    const nav = router.state.navigation;
    if (nav.state !== 'idle') {
      return `router:${nav.state}:${createPath(nav.location)}`;
    }
    return undefined;
  };
  if (router) reasonProviders.add(routerReasonProvider);

  const stableCheckListeners = new Set<() => void>();
  const notifyStableCheck = () => {
    stableCheckListeners.forEach(fn => fn());
  };

  const vtHandle = router
    ? retainViewTransitionTracker(router, notifyStableCheck)
    : { isActive: () => false, reset: () => {}, release: () => {} };

  const releaseRouterDispose = router
    ? retainRouterDisposeObserver(router, () => {
        vtHandle.reset();
        notifyStableCheck();
      })
    : () => {};

  const unsubRouter = router ? router.subscribe(notifyStableCheck) : () => {};

  const computePending = (): {
    hasBlockingWork: boolean;
    blocked: boolean;
    pending: LithentStablePending;
  } => {
    const pending: LithentStablePending = {};
    let hasBlockingWork = false;
    let blocked = false;

    const concurrentPending = Boolean(concurrentCore.hasPending?.());
    if (concurrentPending) {
      pending.concurrentPending = true;
      hasBlockingWork = true;
    }

    if (router && !isRouterDisposed(router)) {
      const navState = router.state.navigation.state;
      if (navState !== 'idle') {
        pending.navigationState = navState;
        hasBlockingWork = true;
      }

      const fetchers = readInFlightFetchers(router);
      if (fetchers.length > 0) {
        pending.fetchers = fetchers;
        hasBlockingWork = true;
      }

      const blockers = readBlockers(router);
      if (blockers.length > 0) {
        pending.blockers = blockers;
        if (blockers.some(b => b.state === 'proceeding')) {
          hasBlockingWork = true;
        }
        if (blockers.some(b => b.state === 'blocked')) {
          blocked = true;
        }
      }

      if (vtHandle.isActive()) {
        pending.viewTransitionActive = true;
        hasBlockingWork = true;
      }
    }

    return { hasBlockingWork, blocked, pending };
  };

  const waitForStable = async (
    timeoutMs = defaultTimeoutMs
  ): Promise<LithentStableResult> => {
    if (disposed) {
      return { settled: true };
    }
    const deadline = Date.now() + Math.max(10, timeoutMs);

    const raceWithDeadline = async <T,>(p: Promise<T>): Promise<boolean> => {
      const left = deadline - Date.now();
      if (left <= 0) return false;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timed = new Promise<false>(resolve => {
        timer = setTimeout(() => resolve(false), left);
      });
      try {
        const res = await Promise.race([p.then(() => true), timed]);
        return res;
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    };

    while (!disposed) {
      // 1. Flush concurrent scheduler + nextTick
      if (concurrentCore.whenIdle) {
        const ok = await raceWithDeadline(concurrentCore.whenIdle());
        if (!ok || disposed) break;
      }
      const tickOk = await raceWithDeadline(nextTick());
      if (!tickOk || disposed) break;

      // 2. Check router navigation, fetchers, proceeding blockers, view transitions
      const snap = computePending();
      if (!snap.hasBlockingWork) {
        // 3. Drain ScrollRestoration microtask flush & re-verify
        const scrollOk = await raceWithDeadline(flushScrollRestoration());
        if (!scrollOk || disposed) break;
        const afterScroll = computePending();
        if (!afterScroll.hasBlockingWork) {
          if (afterScroll.blocked) {
            return {
              settled: true,
              blocked: true,
              reason: 'Navigation intercepted by an active useBlocker.',
              pending: afterScroll.pending,
            };
          }
          return { settled: true };
        }
      }

      const remaining = deadline - Date.now();
      if (remaining <= 0) break;

      await new Promise<void>(resolve => {
        let done = false;
        const finish = () => {
          if (done) return;
          done = true;
          clearTimeout(pollTimer);
          stableCheckListeners.delete(finish);
          resolve();
        };
        stableCheckListeners.add(finish);
        const pollTimer = setTimeout(finish, Math.min(16, remaining));
      });
    }

    if (disposed) {
      return { settled: true };
    }

    const finalSnap = computePending();
    const parts: string[] = [];
    if (finalSnap.pending.concurrentPending) parts.push('lithent-concurrent');
    if (finalSnap.pending.navigationState)
      parts.push(`navigation=${finalSnap.pending.navigationState}`);
    if (finalSnap.pending.fetchers?.length)
      parts.push(`fetchers=${finalSnap.pending.fetchers.length}`);
    if (finalSnap.pending.blockers?.length)
      parts.push(`blockers=${finalSnap.pending.blockers.length}`);
    if (finalSnap.pending.viewTransitionActive) parts.push('viewTransition');

    return {
      settled: false,
      ...(finalSnap.blocked ? { blocked: true } : {}),
      reason: `Lithent did not settle within ${timeoutMs}ms${parts.length ? ` (pending: ${parts.join(', ')})` : ''}.`,
      pending: finalSnap.pending,
    };
  };

  const captureTurnTrace = (): LithentAdapterTraceSnapshot => {
    moveToTapeClock();
    const routerSummary =
      router && !isRouterDisposed(router)
        ? {
            location: createPath(router.state.location),
            navigationState: router.state.navigation.state,
            inFlightFetchers: readInFlightFetchers(router),
            blockers: readBlockers(router),
            viewTransitionActive: vtHandle.isActive(),
          }
        : undefined;

    return {
      recentRenews: renews.slice(),
      pendingConcurrent: Boolean(concurrentCore.hasPending?.()),
      ...(routerSummary ? { router: routerSummary } : {}),
      ...(lastTurnTrace ? { lastTurnTrace } : {}),
    };
  };

  const adapter: LithentAxtapeAdapter = {
    name: 'lithent',
    waitForStable,
    captureTurnTrace,
  };

  const callSemanticAction = async (
    name: string,
    args: Record<string, unknown> = {},
    callOptions: CallSemanticActionOptions = {}
  ): Promise<{ result: ToolCallResult; trace: LithentTurnTrace }> => {
    const t0 = Date.now();
    const readOnly = callOptions.readOnly ?? defaultReadOnly;

    if (disposed) {
      const result: ToolCallResult = {
        ok: false,
        error: {
          code: 'REJECTED',
          message: 'Lithent axtape connection has been disposed.',
        },
      };
      const trace: LithentTurnTrace = {
        tool: { name, ok: false, error: result.error },
        durationMs: 0,
        settled: true,
        renews: [],
      };
      return { result, trace };
    }

    if (!bridge) {
      const result: ToolCallResult = {
        ok: false,
        error: {
          code: 'NOT_FOUND',
          message:
            'No AgentBridge was provided to connectLithentAxtape({ bridge }).',
        },
      };
      const trace: LithentTurnTrace = {
        tool: { name, ok: false, error: result.error },
        durationMs: 0,
        settled: true,
        renews: [],
      };
      return { result, trace };
    }

    if (readOnly) {
      const result: ToolCallResult = {
        ok: false,
        error: {
          code: 'REJECTED',
          message: `Tool "${name}" blocked because readOnly mode is enabled.`,
        },
      };
      const trace: LithentTurnTrace = {
        tool: { name, ok: false, error: result.error },
        durationMs: Date.now() - t0,
        settled: true,
        renews: [],
      };
      lastTurnTrace = trace;
      return { result, trace };
    }

    const beforeLocation =
      router && !isRouterDisposed(router)
        ? createPath(router.state.location)
        : undefined;
    const beforeBlockedSigs =
      router && !isRouterDisposed(router)
        ? blockedSignature(readBlockers(router))
        : [];
    const beforeState = bridge.getState();
    const startTotalRenews = totalRenewCount;

    const actionToken: ActionToken = { label: `agent:${name}` };
    activeActionStack.push(actionToken);
    let result: ToolCallResult;
    let stable: LithentStableResult;
    try {
      result = await bridge.callTool(name, args);
      stable = await waitForStable(callOptions.timeoutMs ?? defaultTimeoutMs);
    } finally {
      const idx = activeActionStack.lastIndexOf(actionToken);
      if (idx >= 0) activeActionStack.splice(idx, 1);
    }

    const afterState = bridge.getState();
    const turnCount = Math.min(
      totalRenewCount - startTotalRenews,
      renews.length
    );
    const turnRenews = turnCount > 0 ? renews.slice(-turnCount) : [];

    let routerTrace: LithentRouterTurnSnapshot | undefined;
    if (router && !isRouterDisposed(router)) {
      const afterLocation = createPath(router.state.location);
      const blockers = readBlockers(router);
      const afterBlockedSigs = blockedSignature(blockers);
      routerTrace = {
        before: beforeLocation ?? afterLocation,
        after: afterLocation,
        navigated:
          beforeLocation !== undefined && beforeLocation !== afterLocation,
        navigationState: router.state.navigation.state,
        blockerIntercepted: hasNewlyBlockedEntry(
          beforeBlockedSigs,
          afterBlockedSigs
        ),
        blockers,
        inFlightFetchers: readInFlightFetchers(router),
        viewTransitionActive: vtHandle.isActive(),
        actionData: router.state.actionData
          ? (safeSnapshot(router.state.actionData) as Record<string, unknown>)
          : null,
        errors: router.state.errors
          ? (safeSnapshot(router.state.errors) as Record<string, unknown>)
          : null,
      };
    }

    const trace: LithentTurnTrace = {
      tool: {
        name,
        ok: result.ok,
        ...(result.ok
          ? { value: safeSnapshot(result.value) }
          : { error: safeSnapshot(result.error) }),
      },
      durationMs: Date.now() - t0,
      settled: stable.settled,
      ...(stable.blocked ? { blocked: true } : {}),
      ...(stable.reason ? { reason: stable.reason } : {}),
      ...(stable.pending ? { pending: stable.pending } : {}),
      ...(routerTrace ? { router: routerTrace } : {}),
      agentStateDiff: diffAgentState(beforeState, afterState),
      renews: turnRenews,
    };

    lastTurnTrace = trace;
    return { result, trace };
  };

  let unregisterAxtape: (() => void) | null = null;
  let attachRetryTimer: ReturnType<typeof setTimeout> | null = null;

  const tryRegisterWithAxtape = (attemptsLeft: number) => {
    if (disposed || unregisterAxtape || typeof window === 'undefined') return;
    const win = window as unknown as WindowWithAxtape;
    if (typeof win.__AXTAPE__?.registerAdapter === 'function') {
      unregisterAxtape = win.__AXTAPE__.registerAdapter(adapter);
      return;
    }
    if (attemptsLeft > 0) {
      attachRetryTimer = setTimeout(() => {
        attachRetryTimer = null;
        tryRegisterWithAxtape(attemptsLeft - 1);
      }, 50);
    }
  };

  if (options.autoRegister !== false) {
    tryRegisterWithAxtape(40);
  }

  const exposeGlobal = options.exposeGlobalHandle !== false;

  const connection: LithentAxtapeConnection = {
    get active() {
      return !disposed;
    },
    adapter,
    router,
    bridge,
    waitForStable,
    callSemanticAction,
    getLatestTrace: () => {
      moveToTapeClock();
      return lastTurnTrace;
    },
    clear: () => {
      renews.length = 0;
      lastTurnTrace = null;
    },
    dispose: () => {
      if (disposed) return;
      disposed = true;
      if (attachRetryTimer !== null) {
        clearTimeout(attachRetryTimer);
        attachRetryTimer = null;
      }
      unregisterAxtape?.();
      unregisterAxtape = null;
      unsubRouter();
      releaseRouterDispose();
      vtHandle.release();
      if (router) reasonProviders.delete(routerReasonProvider);
      releaseRenew();
      // Wake any active waitForStable callers before clearing listeners so pollTimers clear immediately
      notifyStableCheck();
      stableCheckListeners.clear();
      if (exposeGlobal) {
        const idx = globalHandleStack.lastIndexOf(connection);
        if (idx >= 0) globalHandleStack.splice(idx, 1);
        syncGlobalHandle();
      }
    },
  };

  if (exposeGlobal && typeof window !== 'undefined') {
    globalHandleStack.push(connection);
    syncGlobalHandle();
  }

  return connection;
};

const OPT_KEYS = [
  'router',
  'bridge',
  'autoRegister',
  'exposeGlobalHandle',
  'traceRenews',
  'defaultTimeoutMs',
  'maxRenews',
  'readOnly',
  'allowInProd',
] as const;

/**
 * Declarative dev-only wrapper around `connectLithentAxtape`.
 * Automatically resolves the nearest `RouterProvider` and `AgentScope` when omitted.
 * Renders nothing and is a no-op during SSR or when `NODE_ENV === 'production'`.
 */
export const LithentAxtape = /*#__PURE__*/ mount<LithentAxtapeProps>(
  (_renew, props) => {
    const key = getComponentKey() as CompKey;
    const context = currentContext();
    const scopeBridge = useAgentBridge();
    let conn: LithentAxtapeConnection | undefined;

    const attach = () => {
      conn?.dispose();
      conn = undefined;
      if (typeof window === 'undefined') return;
      const router =
        props.router ?? context?.router ?? componentRouter(key) ?? undefined;
      conn = connectLithentAxtape({
        ...props,
        router,
        bridge: props.bridge ?? scopeBridge,
      });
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

export interface ScopedCssSourceInfo {
  scopeAttr: string;
  cssFile: string;
  componentFiles: string[];
}

export type ScopedCssReverseMap = Record<string, ScopedCssSourceInfo>;

export interface LayoutAuditIssueLike {
  element?: Element | null;
  selector?: string;
  scopeAttr?: string;
  attributes?: Record<string, string>;
  [key: string]: unknown;
}

export type EnrichedLayoutAuditIssue<T extends LayoutAuditIssueLike> = T & {
  scopedCss?: ScopedCssSourceInfo[];
};

const DEFAULT_SCOPE_ATTR_PREFIX = 'data-l-';

const escapePrefixRegExp = (value: string): string =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const readGlobalScopeMap = (): ScopedCssReverseMap | null => {
  const g = globalThis as unknown as {
    __LITHENT_SCOPED_CSS_MAP__?: ScopedCssReverseMap;
  };
  return g.__LITHENT_SCOPED_CSS_MAP__ ?? null;
};

const collectScopeAttrsFromElement = (
  element: Element,
  prefix: string,
  walkAncestors: boolean
): string[] => {
  const found: string[] = [];
  const seen = new Set<string>();
  const lowerPrefix = prefix.toLowerCase();
  let current: Element | null = element;
  while (current) {
    const attrs = current.attributes;
    if (attrs) {
      for (let i = 0; i < attrs.length; i += 1) {
        const name = attrs[i].name.toLowerCase();
        if (name.startsWith(lowerPrefix) && !seen.has(name)) {
          seen.add(name);
          found.push(name);
        }
      }
    }
    if (!walkAncestors || found.length > 0) break;
    current = current.parentElement;
  }
  return found;
};

export interface ResolveScopedCssOptions {
  scopeMap?: ScopedCssReverseMap | null;
  walkAncestors?: boolean;
  attributePrefix?: string;
}

/**
 * Dev-only reverse lookup from a DOM element, `data-l-<hash>` attribute name,
 * or attribute list to its source `*.scoped.css` file(s) (`RQ-9`, `#226`).
 * Keep the `process.env.NODE_ENV` check inline so production builds
 * dead-code-eliminate the lookup body to a no-op returning `[]`.
 */
export const resolveScopedCssSource = (
  target: Element | string | ReadonlyArray<string> | null | undefined,
  options: ResolveScopedCssOptions = {}
): ScopedCssSourceInfo[] => {
  if (process.env.NODE_ENV === 'production') {
    return [];
  }
  if (!target) return [];
  const map = options.scopeMap ?? readGlobalScopeMap();
  if (!map) return [];

  const prefix = options.attributePrefix ?? DEFAULT_SCOPE_ATTR_PREFIX;
  const escapedPrefix = escapePrefixRegExp(prefix);
  const exactAttrRe = new RegExp(`^${escapedPrefix}[a-z0-9_-]+$`, 'i');
  const selectorAttrRe = new RegExp(`\\b(${escapedPrefix}[a-z0-9_-]+)`, 'gi');

  let attrs: string[];
  if (typeof target === 'string') {
    const trimmed = target.trim();
    attrs = exactAttrRe.test(trimmed)
      ? [trimmed.toLowerCase()]
      : Array.from(trimmed.matchAll(selectorAttrRe), m => m[1].toLowerCase());
  } else if (Array.isArray(target)) {
    attrs = target
      .filter(
        (item): item is string =>
          typeof item === 'string' && exactAttrRe.test(item.trim())
      )
      .map(item => item.trim().toLowerCase());
  } else if (typeof target === 'object' && 'attributes' in target) {
    attrs = collectScopeAttrsFromElement(
      target as Element,
      prefix,
      options.walkAncestors ?? true
    );
  } else {
    attrs = [];
  }

  const out: ScopedCssSourceInfo[] = [];
  const seen = new Set<string>();
  for (const attr of attrs) {
    if (seen.has(attr)) continue;
    seen.add(attr);
    if (!Object.prototype.hasOwnProperty.call(map, attr)) continue;
    const entry = map[attr];
    if (entry) {
      out.push({
        scopeAttr: entry.scopeAttr || attr,
        cssFile: entry.cssFile,
        componentFiles: Array.isArray(entry.componentFiles)
          ? [...entry.componentFiles]
          : [],
      });
    }
  }
  return out;
};

/**
 * Enrich `@axtape/core` `layoutAudit` issues with their originating
 * `*.scoped.css` file(s) using the dev-only `data-l-<hash>` reverse map
 * (`RQ-9`, `M-6`). Keep the `process.env.NODE_ENV` check inline so production
 * builds dead-code-eliminate the reverse lookup completely.
 */
export const enrichLayoutAudit = <T extends LayoutAuditIssueLike>(
  issues: ReadonlyArray<T>,
  options: ResolveScopedCssOptions = {}
): EnrichedLayoutAuditIssue<T>[] => {
  if (process.env.NODE_ENV === 'production') {
    return issues.map(item => ({ ...item }));
  }

  return issues.map(issue => {
    let matches: ScopedCssSourceInfo[] = [];
    if (issue.element) {
      matches = resolveScopedCssSource(issue.element, options);
    }
    if (matches.length === 0 && issue.scopeAttr) {
      matches = resolveScopedCssSource(issue.scopeAttr, options);
    }
    if (matches.length === 0 && issue.attributes) {
      matches = resolveScopedCssSource(Object.keys(issue.attributes), options);
    }
    if (matches.length === 0 && issue.selector) {
      matches = resolveScopedCssSource(issue.selector, options);
    }
    return matches.length > 0 ? { ...issue, scopedCss: matches } : { ...issue };
  });
};
