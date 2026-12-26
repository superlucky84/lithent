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
  initialValue: V
): (ctx: C & NoDuplicateKey<K>) => C & { readonly [P in K]: State<V> } {
  return ctx =>
    assignContext(ctx, {
      [key]: state(initialValue, ctx.renew),
    } as { readonly [P in K]: State<V> });
}

/**
 * Subscribes a `store()` or `lstore()` source to `ctx.renew` and exposes it on `ctx[key]`.
 */
export function withStore<
  K extends string,
  T,
  C extends PipelineContextBase = PipelineContextBase,
>(
  key: ContextKey<K>,
  source: StoreSource<T>,
  options?: WithStoreOptions<T>
): (ctx: C & NoDuplicateKey<K>) => C & { readonly [P in K]: T } {
  return ctx => {
    const storeOption =
      options?.cache !== undefined ? { cache: options.cache } : undefined;
    const storeValue =
      typeof source === 'function'
        ? source(ctx.renew, options?.observe ?? null, storeOption)
        : source.watch(ctx.renew, options?.observe ?? null, storeOption);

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
  return ctx =>
    assignContext(ctx, {
      [key]: computed(() => compute(ctx)),
    } as { readonly [P in K]: Computed<V> });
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

/**
 * Terminal pipeline step that produces the component's Lithent updater function.
 */
export function render<C extends PipelineContextBase>(
  view: (ctx: C, props: ExtractProps<C>) => MiddleStateWDom
): (ctx: C) => PipelineUpdater<ExtractProps<C>> {
  return ctx => {
    const cacheCheck = (ctx as InternalCacheCarrier)[CACHE_DEPS_SYMBOL];
    const updater: PipelineUpdater<ExtractProps<C>> = props => view(ctx, props);
    return cacheCheck
      ? memoizeUpdater(props => cacheCheck(ctx, props), updater)
      : updater;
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
