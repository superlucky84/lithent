import { agentState } from 'lithent/agent';
import { metadata, registerActions } from './agent';
import { bindDraft } from './draft';
import type { DraftOptions } from './draft';
import type { Watch } from 'state-ref';
import { mount, mountCallback, updateCallback } from 'lithent';
import type { MiddleStateWDom, Props } from 'lithent';
import {
  computed,
  createLatestTask,
  state,
  useOwnerScope,
} from 'lithent/helper';
import type { Computed, LatestTask, State } from 'lithent/helper';
import { SideEffect } from 'fp-pack';
import { CACHE_DEPS_SYMBOL } from './types';
import type {
  ActionRecord,
  CacheDepsFn,
  ComponentOptions,
  ContextKey,
  ExtractProps,
  InternalCacheCarrier,
  MergeActions,
  NoDuplicateActionKeys,
  NoDuplicateKey,
  PipelineComponent,
  PipelineContextBase,
  PipelineInit,
  PipelineUpdater,
  StoreSource,
  WithStoreOptions,
} from './types';

function assignContext<C extends object, Extra extends object>(
  ctx: C,
  extra: Extra
): C & Extra {
  const next = Object.assign({}, ctx, extra) as C &
    Extra &
    InternalCacheCarrier;
  const cacheDeps = (ctx as InternalCacheCarrier)[CACHE_DEPS_SYMBOL];
  if (cacheDeps) {
    Object.defineProperty(next, CACHE_DEPS_SYMBOL, {
      value: cacheDeps,
      enumerable: false,
      configurable: true,
    });
  }
  return next;
}

function memoizeUpdater<P>(
  checkDeps: (props: P) => unknown[],
  updater: (props: P) => MiddleStateWDom
): (props: P) => MiddleStateWDom {
  let hasCached = false;
  let prevDeps: unknown[] = [];
  let cachedResult: MiddleStateWDom = null;

  return (props: P) => {
    const nextDeps = checkDeps(props);
    const isSame =
      hasCached &&
      prevDeps.length === nextDeps.length &&
      prevDeps.every((dep, index) => Object.is(dep, nextDeps[index]));

    if (isSame) {
      return cachedResult;
    }

    prevDeps = nextDeps;
    cachedResult = updater(props);
    hasCached = true;
    return cachedResult;
  };
}

/**
 * Creates a Lithent component authored as an `fp-pack` setup pipeline.
 *
 * `init.props()` always returns the latest props on every update, and
 * `init.scope` is an `OwnerScope` automatically disposed on unmount.
 */
export function component<P = Props>(
  setup: (init: PipelineInit<P>) => PipelineUpdater<P>,
  options?: ComponentOptions
): PipelineComponent<P> {
  return mount<P>((renew, initialProps, children) => {
    let currentProps = initialProps;
    const scope = useOwnerScope(options?.reportCleanupError);

    const init: PipelineInit<P> = {
      renew,
      props: () => currentProps,
      children,
      scope,
    };

    const updater = setup(init);

    return (nextProps: P) => {
      currentProps = nextProps;
      return updater(nextProps);
    };
  });
}

/**
 * Adds a reactive `State<V>` field bound to `ctx.renew`.
 */
export function withState<
  K extends string,
  V,
  C extends PipelineContextBase = PipelineContextBase,
>(
  key: ContextKey<K>,
  initialValue: V,
  options?: { agent?: string }
): (ctx: C & NoDuplicateKey<K>) => C & { readonly [P in K]: State<V> } {
  return ctx => {
    const field = state(initialValue, ctx.renew);
    metadata(ctx).states.push(key);
    if (options?.agent) agentState(options.agent, () => field.v);
    return assignContext(ctx, { [key]: field } as {
      readonly [P in K]: State<V>;
    });
  };
}

/**
 * Subscribes a `store()` or `lstore()` source to `ctx.renew` and exposes it on `ctx[key]`.
 */
export function withStore<
  R extends { value: unknown },
  C extends PipelineContextBase = PipelineContextBase,
>(
  source: Watch<R['value']> & (() => R),
  options: DraftOptions
): (ctx: C & NoDuplicateKey<'store'>) => C & { readonly store: R };
export function withStore<
  K extends string,
  R extends { value: unknown },
  C extends PipelineContextBase = PipelineContextBase,
>(
  key: ContextKey<K>,
  source: Watch<R['value']> & (() => R),
  options: DraftOptions
): (ctx: C & NoDuplicateKey<K>) => C & { readonly [P in K]: R };
export function withStore<
  K extends string,
  T,
  C extends PipelineContextBase = PipelineContextBase,
>(
  key: ContextKey<K>,
  source: StoreSource<T>,
  options?: WithStoreOptions<T>
): (ctx: C & NoDuplicateKey<K>) => C & { readonly [P in K]: T };
export function withStore<K extends string, T, C extends PipelineContextBase>(
  keyOrWatch: ContextKey<K> | Watch<T>,
  input: StoreSource<T> | Watch<T> | DraftOptions,
  config?: WithStoreOptions<T> | DraftOptions
) {
  const key = typeof keyOrWatch === 'string' ? keyOrWatch : 'store';
  const options =
    typeof keyOrWatch === 'string' ? config : (input as DraftOptions);
  return (ctx: C) => {
    if (options && 'agentDraft' in options && options.agentDraft === true) {
      metadata(ctx).stores.push(key);
      const watch = (
        typeof keyOrWatch === 'string' ? input : keyOrWatch
      ) as Watch<T>;
      return assignContext(ctx, { [key]: bindDraft(ctx, key, watch, options) });
    }
    if (typeof keyOrWatch !== 'string') {
      throw new TypeError(
        'withStore(watch, options) requires { agentDraft: true } or a string key'
      );
    }
    metadata(ctx).stores.push(key);
    const source = input as StoreSource<T>;
    const storeOptions = options as WithStoreOptions<T> | undefined;
    const storeOption =
      storeOptions?.cache !== undefined
        ? { cache: storeOptions.cache }
        : undefined;
    const storeValue =
      typeof source === 'function'
        ? source(ctx.renew, storeOptions?.observe ?? null, storeOption)
        : source.watch(ctx.renew, storeOptions?.observe ?? null, storeOption);

    if (storeOptions?.agent) {
      agentState(storeOptions.agent, () => storeValue);
    }

    return assignContext(ctx, {
      [key]: storeValue,
    } as { readonly [P in K]: T });
  };
}

/**
 * Adds a read-only `Computed<V>` field derived from the accumulated context.
 */
export function withDerived<K extends string, C extends PipelineContextBase, V>(
  key: ContextKey<K>,
  compute: (ctx: C) => V
): (ctx: C & NoDuplicateKey<K>) => C & { readonly [P in K]: Computed<V> } {
  return ctx => {
    // Replay derived steps and action factories in setup order for each draft.
    const info = metadata(ctx);
    const previous = info.bind;
    if (info.draft) {
      const storeKey = info.draft.key;
      info.bind = ref => {
        const prior = previous?.(ref);
        const fields = prior?.fields ?? { [storeKey]: ref };
        const local = {
          ...ctx,
          ...fields,
          ...(prior?.actions ? { actions: prior.actions } : {}),
        };
        return {
          actions: prior?.actions,
          fields: { ...fields, [key]: computed(() => compute(local)) },
        };
      };
    }
    return assignContext(ctx, {
      [key]: computed(() => compute(ctx)),
    } as { readonly [P in K]: Computed<V> });
  };
}

/**
 * Attaches or merges named actions onto `ctx.actions`.
 * Chained `withActions` calls preserve earlier actions and reject duplicate action names.
 */
export function withActions<
  C extends PipelineContextBase,
  A extends ActionRecord,
>(
  factory: (ctx: C) => A
): (ctx: C & NoDuplicateActionKeys<C, A>) => MergeActions<C, A> {
  return ctx => {
    const nextActions = factory(ctx);
    registerActions(ctx, factory, nextActions);
    const existing = (ctx as { readonly actions?: Record<string, unknown> })
      .actions;
    const merged = existing
      ? Object.assign({}, existing, nextActions)
      : Object.assign({}, nextActions);

    return assignContext(ctx, { actions: merged }) as unknown as MergeActions<
      C,
      A
    >;
  };
}

/**
 * Registers a mount lifecycle callback (and optional unmount cleanup).
 */
export function withMount<C extends PipelineContextBase>(
  effectFn: (ctx: C) => (() => void) | void
): (ctx: C) => C {
  return ctx => {
    mountCallback(() => effectFn(ctx));
    return ctx;
  };
}

/**
 * Registers a reactive effect that runs on mount and whenever `deps(ctx)` changes.
 * If `effectFn` returns a cleanup function, it runs before each re-execution and on unmount.
 * When `deps` is omitted, the effect re-runs on every update (matching Lithent's `updateCallback`).
 */
export function withEffect<C extends PipelineContextBase>(
  effectFn: (ctx: C) => (() => void) | void,
  deps?: (ctx: C) => unknown[]
): (ctx: C) => C {
  return ctx => {
    let cleanup: (() => void) | void;

    const runCleanup = () => {
      if (typeof cleanup === 'function') {
        const fn = cleanup;
        cleanup = undefined;
        fn();
      }
    };

    const runEffect = () => {
      cleanup = effectFn(ctx);
    };

    mountCallback(() => {
      runEffect();
      return runCleanup;
    });

    updateCallback(
      () => {
        runCleanup();
        return runEffect;
      },
      deps ? () => deps(ctx) : () => []
    );

    return ctx;
  };
}

/**
 * Attaches a `LatestTask` group bound to `ctx.scope`.
 * Overlapping runs cancel previous AbortSignals, and unmount cancels in-flight work.
 */
export function withLatestTask<
  K extends string,
  C extends PipelineContextBase = PipelineContextBase,
>(
  key: ContextKey<K>
): (ctx: C & NoDuplicateKey<K>) => C & { readonly [P in K]: LatestTask } {
  return ctx =>
    assignContext(ctx, {
      [key]: createLatestTask(ctx.scope),
    } as { readonly [P in K]: LatestTask });
}

/**
 * Memoizes the downstream `render` updater while all dependency values stay equal
 * (`Object.is`), including falsy view outputs (`null`, `false`, `""`, `0`).
 * Multiple `withCache` steps in one pipeline combine their dependency lists.
 */
export function withCache<C extends PipelineContextBase>(
  deps: (ctx: C, props: ExtractProps<C>) => unknown[]
): (ctx: C) => C {
  return ctx => {
    const prevCheck = (ctx as InternalCacheCarrier)[CACHE_DEPS_SYMBOL];
    const nextCheck: CacheDepsFn<C, ExtractProps<C>> = prevCheck
      ? (currentCtx, props) => [
          ...prevCheck(currentCtx, props),
          ...deps(currentCtx, props),
        ]
      : deps;

    const next = Object.assign({}, ctx) as C & InternalCacheCarrier;
    Object.defineProperty(next, CACHE_DEPS_SYMBOL, {
      value: nextCheck,
      enumerable: false,
      configurable: true,
    });
    return next;
  };
}

type GuardCheck = (props: unknown) => null | { value: MiddleStateWDom };
const checks = new WeakMap<PipelineContextBase['scope'], GuardCheck[]>();
export function withGuard<C extends PipelineContextBase>(
  predicate: (ctx: C, props: ExtractProps<C>) => boolean,
  fallback: (ctx: C, props: ExtractProps<C>) => MiddleStateWDom
): (ctx: C) => C {
  return ctx => {
    const list = checks.get(ctx.scope) ?? [];
    list.push(props =>
      predicate(ctx, props as ExtractProps<C>)
        ? { value: fallback(ctx, props as ExtractProps<C>) }
        : null
    );
    checks.set(ctx.scope, list);
    return ctx;
  };
}

/**
 * Terminal pipeline step that produces the component's Lithent updater function.
 */
export function render<C extends PipelineContextBase>(
  view: (ctx: C, props: ExtractProps<C>) => MiddleStateWDom
): (ctx: C) => PipelineUpdater<ExtractProps<C>> {
  return ctx => {
    const cacheCheck = (ctx as InternalCacheCarrier)[CACHE_DEPS_SYMBOL];
    const updater: PipelineUpdater<ExtractProps<C>> = props => view(ctx, props);
    const draft = metadata(ctx).draft;
    const draw = cacheCheck
      ? memoizeUpdater(props => {
          const deps = cacheCheck(ctx, props);
          if (!draft) return deps;
          const change = draft.changes()[0];
          return [...deps, change?.owner, change?.version];
        }, updater)
      : updater;
    const guards = checks.get(ctx.scope);
    if (!guards) return draw;
    return props => {
      for (const check of guards) {
        const match = check(props);
        if (match) return match.value;
      }
      return draw(props);
    };
  };
}

/**
 * Render/logic guard for `fp-pack`'s `pipeSideEffect` + `runPipeResult`.
 * Short-circuits with `SideEffect.of(() => fallback(input), label)` when `predicate(input)` is true.
 */
export function guard<T, R>(
  predicate: (input: T) => boolean,
  fallback: (input: T) => R,
  label?: string
): (input: T) => T | SideEffect<R> {
  return input =>
    predicate(input) ? SideEffect.of(() => fallback(input), label) : input;
}
