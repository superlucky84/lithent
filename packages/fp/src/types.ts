import type {
  Component,
  MiddleStateWDom,
  MiddleStateWDomChildren,
  Props,
  Renew,
  WDom,
} from 'lithent';
import type {
  CleanupErrorReporter,
  OwnerScope,
  StoreObserver,
  StoreOptions,
  StoreRenew,
} from 'lithent/helper';

/**
 * Keys reserved by the pipeline runtime and action container.
 * Attempting to bind a state, store, derived, or task under these keys
 * fails at compile time.
 */
export type ReservedContextKey =
  | 'renew'
  | 'props'
  | 'children'
  | 'scope'
  | 'actions';

export type ContextKey<K extends string> = Exclude<K, ReservedContextKey>;

/**
 * Structural error marker used by `NoDuplicateKey<K>`.
 * Because the marker requires a branded property, an existing context key
 * of any normal type (`State<T>`, `Computed<T>`, store, task, etc.) fails
 * assignability at the exact duplicate pipeline step.
 */
export interface DuplicateKeyError<K extends string> {
  readonly __lithent_duplicate_key__: K;
}

export type NoDuplicateKey<K extends string> = {
  readonly [P in K]?: DuplicateKeyError<K>;
};

export interface DuplicateActionKeyError<K extends string> {
  readonly __lithent_duplicate_action_key__: K;
}

export type ActionRecord = Record<string, (...args: never[]) => unknown>;

export type NoDuplicateActionKeys<C, A extends ActionRecord> = C extends {
  readonly actions: infer Existing;
}
  ? keyof Existing & keyof A extends never
    ? unknown
    : {
        readonly actions: {
          readonly [P in Extract<
            keyof Existing & keyof A,
            string
          >]: DuplicateActionKeyError<P>;
        };
      }
  : unknown;

export type MergeActions<C, A extends ActionRecord> = C extends {
  readonly actions: infer Existing;
}
  ? Omit<C, 'actions'> & { readonly actions: Existing & A }
  : C & { readonly actions: A };

/**
 * Initial context passed into `component<P>((init) => pipe(init, ...))`.
 */
export interface PipelineInit<P = Props> {
  readonly renew: Renew;
  readonly props: () => P;
  readonly children: WDom[];
  readonly scope: OwnerScope;
}

/**
 * Minimum context shape accepted by pipeline steps.
 * Kept broad on `props` so concrete `PipelineInit<MyProps>` values remain
 * assignable without widening `P`.
 */
export interface PipelineContextBase {
  readonly renew: Renew;
  readonly props: () => unknown;
  readonly children: WDom[];
  readonly scope: OwnerScope;
}

export type ExtractProps<C> = C extends { readonly props: () => infer P }
  ? P
  : Props;

export type PipelineUpdater<P = Props> = (props: P) => MiddleStateWDom;

export type PipelineComponentProps<P> = unknown extends P ? Props : P;

export type PipelineComponent<P = Props> = (
  _props: PipelineComponentProps<P>,
  _children?: MiddleStateWDomChildren
) => Component<P>;

export interface ComponentOptions {
  reportCleanupError?: CleanupErrorReporter;
}

/**
 * Compatible with both `store()` (callable) and `lstore()` (`.watch()`).
 */
export type StoreSource<T> =
  | ((
      renew?: StoreRenew<T>,
      makeObserver?: StoreObserver<T> | null,
      userOption?: StoreOptions
    ) => T)
  | {
      watch: (
        renew?: StoreRenew<T>,
        makeObserver?: StoreObserver<T> | null,
        userOption?: StoreOptions
      ) => T;
    };

export interface WithStoreOptions<T> {
  observe?: StoreObserver<T> | null;
  cache?: boolean;
  /** Expose the store's current snapshot read-only to `<AgentScope>` (`DC-15`). */
  agent?: string;
  /** Explicit `false` keeps normal store subscription (never creates a draft). */
  agentDraft?: false;
}

export const CACHE_DEPS_SYMBOL = Symbol.for('lithent.fp.cacheDeps');

export type CacheDepsFn<C, P> = (ctx: C, props: P) => unknown[];

export interface InternalCacheCarrier {
  readonly [CACHE_DEPS_SYMBOL]?: CacheDepsFn<unknown, unknown>;
}
