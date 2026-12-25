import {
  getComponentKey,
  h,
  mount,
  mountCallback,
  mountReadyCallback,
  useRenew,
} from 'lithent';
import type { CompKey, MiddleStateWDom } from 'lithent';
import {
  errorBoundaryId,
  extractSubmission,
  findActionMatch,
  hasAnyAction,
  makeRequestBody,
  methodNotAllowed,
} from './action';
import {
  currentContext,
  findContext,
  resolveActionTarget,
  resolveTo,
  routerOf,
  stripActionBasename,
} from './context';
import type { RouteContext } from './context';
import { ErrorResponse, notFound } from './errors';
import { createLocation } from './history';
import type { Location } from './history';
import { createPath, resolvePath } from './path';
import {
  reportFailure,
  reportLateHook,
  reportNoHandler,
  routeName,
} from './report';
import { RouterContextProvider } from './route-context';
import {
  DATA_PARAM,
  appPathname,
  loadLazy,
  parseRawSearch,
  readDataPayload,
  redirectUrl,
  revive,
  routerInternals,
  runClientMiddleware,
  runSearchValidator,
  settle,
  unwrapLocalLoader,
} from './router';
import type {
  DataRoute,
  DataRouteMatch,
  FormEncType,
  FormMethod,
  NavigationSubmission,
  Outcome,
  Router,
  SubmitOptions,
  SubmitTarget,
} from './router';
import type { To } from './types';

export type FetcherState = 'idle' | 'submitting' | 'loading';

export type FetcherSnapshot<T = unknown> = {
  readonly key: string;
  readonly state: FetcherState;
  readonly data: T | undefined;
  readonly formMethod?: Uppercase<FormMethod>;
  readonly formAction?: string;
  readonly formEncType?: FormEncType;
  readonly formData?: FormData;
};

export type UseFetcherOptions = {
  /** Shared key so multiple components observe and drive the same fetcher. */
  key?: string;
};

export type FetcherSubmitOptions = Omit<
  SubmitOptions,
  'replace' | 'preventScrollReset'
>;

export type FetcherFormProps = {
  method?: FormMethod;
  action?: To;
  encType?: FormEncType;
  onSubmit?: (event: SubmitEvent) => void;
  [attribute: string]: unknown;
};

/** One load or submission. `outcome` is known before the run ends (`watchFetchers`). */
export type FetcherRun = AbortController & { outcome?: 'ok' | 'error' };

export type FetcherRecord = {
  key: string;
  /** Where the current load or submission goes (`watchFetchers`). */
  target?: Location;
  snapshot: FetcherSnapshot;
  controller: FetcherRun | null;
  refs: number;
  touched: boolean;
  listeners: Set<() => void>;
};

type FetcherStore = {
  disposed: boolean;
  nextId: number;
  entries: Map<string, FetcherRecord>;
  allListeners: Set<() => void>;
};

let stores: WeakMap<Router, FetcherStore> | undefined;

const idleSnapshot = (
  key: string,
  data: unknown = undefined
): FetcherSnapshot => ({
  key,
  state: 'idle',
  data,
});

const getStore = (router: Router): FetcherStore => {
  if (!stores) stores = new WeakMap();
  let store = stores.get(router);
  if (!store) {
    store = {
      disposed: false,
      nextId: 0,
      entries: new Map(),
      allListeners: new Set(),
    };
    stores.set(router, store);
    // Wrap `router.dispose` lazily on first fetcher use so `router.ts` pays 0B
    // in apps that never import `useFetcher` / `useFetchers` (DC-36, #160).
    const originalDispose = router.dispose;
    router.dispose = () => {
      store!.disposed = true;
      store!.entries.forEach(rec => {
        if (rec.controller) {
          rec.controller.abort();
          rec.controller = null;
        }
        rec.listeners.clear();
      });
      store!.entries.clear();
      store!.allListeners.clear();
      originalDispose();
    };
  }
  return store;
};

const ensureRecord = (store: FetcherStore, key: string): FetcherRecord => {
  let rec = store.entries.get(key);
  if (!rec) {
    rec = {
      key,
      snapshot: idleSnapshot(key),
      controller: null,
      refs: 0,
      touched: false,
      listeners: new Set(),
    };
    store.entries.set(key, rec);
  }
  return rec;
};

const notifyAll = (store: FetcherStore) => {
  store.allListeners.forEach(fn => fn());
};

const setRecordSnapshot = (
  store: FetcherStore,
  rec: FetcherRecord,
  snapshot: FetcherSnapshot
) => {
  rec.touched = true;
  rec.snapshot = snapshot;
  rec.listeners.forEach(fn => fn());
  notifyAll(store);
};

const listSnapshots = (store: FetcherStore): FetcherSnapshot[] => {
  const out: FetcherSnapshot[] = [];
  store.entries.forEach(rec => {
    if (rec.touched) out.push(rec.snapshot);
  });
  return out;
};

/** Observe existing records without creating a store or wrapping dispose. */
export const inspectFetchers = (router: Router): FetcherSnapshot[] => {
  const store = stores?.get(router);
  return store ? listSnapshots(store) : [];
};

/** Called on every change of a fetcher, with all of them (`@lithent/router/recorder`). */
export const watchFetchers = (
  router: Router,
  listener: (records: ReadonlyMap<string, Readonly<FetcherRecord>>) => void
) => {
  const store = getStore(router);
  store.allListeners.add(() => listener(store.entries));
};

const hasAnyLoader = (r: DataRoute) =>
  !!(r.loader || r.clientLoader || r.hasServerLoader);

/** Ends a load or a submission with an error, which the page shows. */
const failFetcher = (
  router: Router,
  store: FetcherStore,
  rec: FetcherRecord,
  own: FetcherRun,
  error: unknown,
  matches?: DataRouteMatch[] | null,
  index = 0
) => {
  try {
    if (process.env.NODE_ENV === 'development') {
      if (matches) {
        const { formMethod = 'GET' } = rec.snapshot;
        const { pathname, search } = rec.target!;
        const request = `A fetcher's ${formMethod} ${pathname}${search}`;
        reportFailure(
          request,
          `${request} failed in ${routeName(matches, index)}.`,
          error
        );
      }
    }
  } catch {
    // No build-time environment.
  }
  clearFetcherOp(rec, own);
  own.outcome = 'error';
  setRecordSnapshot(store, rec, idleSnapshot(rec.key, rec.snapshot.data));
  routerInternals
    .get(router)!
    .e({ errors: { [errorBoundaryId(router, matches, index)]: error } }, true);
};

const beginFetcherOp = (rec: FetcherRecord): FetcherRun => {
  if (rec.controller) rec.controller.abort();
  return (rec.controller = new AbortController());
};

const clearFetcherOp = (rec: FetcherRecord, own: AbortController) => {
  if (rec.controller === own) rec.controller = null;
};

const waitForIdle = (router: Router, signal: AbortSignal): Promise<void> =>
  router.state.navigation.state === 'idle'
    ? Promise.resolve()
    : new Promise<void>(resolve => {
        const done = () => {
          unsub();
          signal.removeEventListener('abort', done);
          resolve();
        };
        const unsub = router.subscribe(s => {
          if (s.navigation.state === 'idle') done();
        });
        signal.addEventListener('abort', done, { once: true });
        if (router.state.navigation.state === 'idle') done();
      });

const handleFetcherRedirect = async (
  router: Router,
  store: FetcherStore,
  rec: FetcherRecord,
  own: FetcherRun,
  redirect: Response,
  targetLocation: ReturnType<typeof createLocation>,
  submission?: NavigationSubmission
): Promise<void> => {
  const internal = routerInternals.get(router)!;
  const { h: history, s: startNavigation } = internal;
  // It did its work, also when the redirect unmounts and aborts this fetcher.
  own.outcome = 'ok';
  const url = redirectUrl(
    redirect,
    router.basename,
    history.origin,
    targetLocation
  );
  if (url.origin !== history.origin) {
    clearFetcherOp(rec, own);
    setRecordSnapshot(store, rec, idleSnapshot(rec.key, rec.snapshot.data));
    if (typeof window !== 'undefined') window.location.replace(url.href);
    return;
  }

  // Keep fetcher in 'loading' while the redirect navigation commits so buttons
  // gated on `fetcher.state !== 'idle'` do not briefly re-enable mid-redirect.
  setRecordSnapshot(store, rec, {
    key: rec.key,
    state: 'loading',
    data: rec.snapshot.data,
  });

  const nextPath = url.pathname + url.search + url.hash;
  const replace = nextPath === createPath(router.state.location);
  await startNavigation(
    createLocation(nextPath),
    replace ? 'REPLACE' : 'PUSH',
    {
      redirects: 1,
      forceRevalidate: true,
      ...(submission
        ? {
            revalidation: {
              ...submission,
              actionStatus: redirect.status,
            },
          }
        : null),
    }
  );

  if (own.signal.aborted || store.disposed) return;

  clearFetcherOp(rec, own);
  setRecordSnapshot(store, rec, idleSnapshot(rec.key, rec.snapshot.data));
};

const runFetcherLoad = async (
  router: Router,
  store: FetcherStore,
  key: string,
  targetTo: To,
  submission?: NavigationSubmission
): Promise<void> => {
  const internal = routerInternals.get(router);
  if (!internal) {
    throw new Error('fetcher.load() cannot run in a server render.');
  }
  if (store.disposed) return;

  const { h: history, f: fetchOption, m: match, r: resolveTarget } = internal;
  const rec = ensureRecord(store, key);
  const own = beginFetcherOp(rec);

  const targetLocation = createLocation(resolveTarget(targetTo));
  rec.target = targetLocation;
  const formAction =
    appPathname(router.basename, targetLocation) + targetLocation.search;

  setRecordSnapshot(store, rec, {
    key,
    state: 'loading',
    data: rec.snapshot.data,
    ...(submission ? { ...submission, formAction } : null),
  });

  const fail = (error: unknown, index?: number) =>
    failFetcher(router, store, rec, own, error, matches, index);

  const matches = match(targetLocation);
  if (!matches) return fail(notFound(targetLocation.pathname));

  if (matches.some(m => m.route.lazy)) {
    const lazyOutcomes = await Promise.all(
      matches.map(m => settle(() => loadLazy(m.route)))
    );
    if (own.signal.aborted || store.disposed) return;
    const errIdx = lazyOutcomes.findIndex(o => 'error' in o);
    if (errIdx !== -1) {
      return fail((lazyOutcomes[errIdx] as { error: unknown }).error, errIdx);
    }
  }

  const targetMatch = findActionMatch(
    matches,
    targetLocation.search,
    hasAnyLoader
  );
  if (!targetMatch) {
    try {
      if (process.env.NODE_ENV === 'development') {
        reportNoHandler(
          'loader',
          `GET ${formAction}`,
          targetLocation.search,
          matches
        );
      }
    } catch {
      // No build-time environment.
    }
    return fail(
      new ErrorResponse(
        400,
        'Bad Request',
        new Error(`No route loader handles GET "${formAction}"`),
        true
      ),
      matches.length - 1
    );
  }

  const targetIndex = matches.indexOf(targetMatch);
  const { route } = targetMatch;

  let search: unknown;
  if (route.validateSearch) {
    const searchOutcome = await settle(() =>
      runSearchValidator(
        route.validateSearch!,
        parseRawSearch(targetLocation.search)
      )
    );
    if (own.signal.aborted || store.disposed) return;
    if ('error' in searchOutcome) return fail(searchOutcome.error, targetIndex);
    if ('value' in searchOutcome) search = searchOutcome.value;
  }

  const targetUrl = history.origin + createPath(targetLocation);
  const request = new Request(targetUrl, { signal: own.signal });

  const fetchServerLoader = async () => {
    const url = new URL(targetUrl);
    url.hash = '';
    url.searchParams.set(DATA_PARAM, route.id);
    const res = await (fetchOption || globalThis.fetch)(url.href, {
      signal: own.signal,
      headers: { Accept: 'application/json' },
    });
    const payload = await readDataPayload(res);
    const errors = payload.errors ? revive(payload.errors) : null;
    if (errors) {
      throw route.id in errors
        ? errors[route.id]
        : errors[Object.keys(errors)[0]];
    }
    return payload.loaderData ? payload.loaderData[route.id] : undefined;
  };

  const fetchContext = new RouterContextProvider();
  let outcome: Outcome = { value: undefined };
  const mwResult = await runClientMiddleware(
    matches,
    request,
    fetchContext,
    async () => {
      outcome = await settle(() => {
        if (route.clientLoader) {
          const serverLoader = () =>
            route.hasServerLoader
              ? fetchServerLoader()
              : route.loader
                ? unwrapLocalLoader(() =>
                    route.loader!({
                      params: targetMatch.params,
                      request,
                      search: search as never,
                      context: fetchContext,
                    })
                  )
                : Promise.resolve(undefined);
          return route.clientLoader({
            params: targetMatch.params,
            request,
            search: search as never,
            serverLoader: serverLoader as () => Promise<never>,
            context: fetchContext,
          });
        }
        if (route.hasServerLoader) return fetchServerLoader();
        return route.loader!({
          params: targetMatch.params,
          request,
          search: search as never,
          context: fetchContext,
        });
      });
    }
  );

  if (own.signal.aborted || store.disposed) return;

  if ('error' in mwResult) return fail(mwResult.error, mwResult.index);

  if ('redirect' in mwResult) {
    outcome = { redirect: mwResult.redirect };
  }

  if ('error' in outcome) return fail(outcome.error, targetIndex);

  if ('redirect' in outcome) {
    return handleFetcherRedirect(
      router,
      store,
      rec,
      own,
      outcome.redirect,
      targetLocation
    );
  }

  clearFetcherOp(rec, own);
  setRecordSnapshot(store, rec, idleSnapshot(key, outcome.value));
};

const runFetcherSubmit = async (
  router: Router,
  store: FetcherStore,
  key: string,
  target: SubmitTarget,
  options: FetcherSubmitOptions,
  context: RouteContext | undefined
): Promise<void> => {
  const internal = routerInternals.get(router);
  if (!internal) {
    throw new Error('fetcher.submit() cannot run in a server render.');
  }
  if (store.disposed) return;

  const {
    h: history,
    f: fetchOption,
    m: match,
    r: resolveTarget,
    s: startNavigation,
  } = internal;
  const { basename } = router;

  const {
    formMethod,
    formEncType,
    formData,
    action: rawAction,
  } = extractSubmission(target, basename, options);

  const resolvedAction = resolveActionTarget(
    router,
    context,
    rawAction,
    formMethod
  );

  if (formMethod === 'GET') {
    const params = new URLSearchParams();
    formData.forEach((v, k) =>
      params.append(k, typeof v === 'string' ? v : v.name)
    );
    const query = params.toString();
    const basePath = resolvePath(
      resolvedAction,
      appPathname(basename, router.state.location)
    );
    const loadTarget = {
      pathname: basePath.pathname,
      search: query ? `?${query}` : '',
      hash: '',
    };
    const formAction = loadTarget.pathname + loadTarget.search;
    return runFetcherLoad(router, store, key, loadTarget, {
      formMethod: 'GET',
      formAction,
      formEncType,
      formData,
    });
  }

  const targetLocation = createLocation(resolveTarget(resolvedAction));
  const formAction =
    appPathname(basename, targetLocation) + targetLocation.search;
  const submission: NavigationSubmission = {
    formMethod,
    formAction,
    formEncType,
    formData,
  };

  const rec = ensureRecord(store, key);
  const own = beginFetcherOp(rec);
  rec.target = targetLocation;

  setRecordSnapshot(store, rec, {
    key,
    state: 'submitting',
    data: rec.snapshot.data,
    ...submission,
  });

  const fail = (error: unknown, index?: number) =>
    failFetcher(router, store, rec, own, error, matches, index);

  const matches = match(targetLocation);
  if (!matches) return fail(notFound(targetLocation.pathname));

  if (matches.some(m => m.route.lazy)) {
    const lazyOutcomes = await Promise.all(
      matches.map(m => settle(() => loadLazy(m.route)))
    );
    if (own.signal.aborted || store.disposed) return;
    const errIdx = lazyOutcomes.findIndex(o => 'error' in o);
    if (errIdx !== -1) {
      return fail((lazyOutcomes[errIdx] as { error: unknown }).error, errIdx);
    }
  }

  const targetMatch = findActionMatch(
    matches,
    targetLocation.search,
    hasAnyAction
  );
  if (!targetMatch) {
    try {
      if (process.env.NODE_ENV === 'development') {
        reportNoHandler(
          'action',
          `${formMethod} ${formAction}`,
          targetLocation.search,
          matches
        );
      }
    } catch {
      // No build-time environment.
    }
    return fail(methodNotAllowed(formMethod, formAction), matches.length - 1);
  }

  const targetUrl = history.origin + createPath(targetLocation);
  const makeActionRequest = () => {
    const reqBody = makeRequestBody(formData, formEncType);
    return new Request(targetUrl, {
      method: formMethod,
      body: reqBody.body,
      headers: reqBody.headers,
      signal: own.signal,
    });
  };

  const fetchServerAction = async () => {
    const url = new URL(targetUrl);
    url.hash = '';
    url.searchParams.set(DATA_PARAM, targetMatch.route.id);
    const reqBody = makeRequestBody(formData, formEncType);
    const res = await (fetchOption || globalThis.fetch)(url.href, {
      method: formMethod,
      body: reqBody.body,
      headers: { Accept: 'application/json', ...reqBody.headers },
      signal: own.signal,
    });
    const payload = await readDataPayload(res);
    const errors = payload.errors ? revive(payload.errors) : null;
    if (errors) {
      throw targetMatch.route.id in errors
        ? errors[targetMatch.route.id]
        : errors[Object.keys(errors)[0]];
    }
    return payload.actionData
      ? payload.actionData[targetMatch.route.id]
      : undefined;
  };

  const { route } = targetMatch;
  const fetchContext = new RouterContextProvider();
  let outcome: Outcome = { value: undefined };
  const mwResult = await runClientMiddleware(
    matches,
    makeActionRequest(),
    fetchContext,
    async () => {
      outcome = await settle(() => {
        if (route.clientAction) {
          const serverAction = () =>
            route.hasServerAction
              ? fetchServerAction()
              : route.action
                ? unwrapLocalLoader(() =>
                    route.action!({
                      params: targetMatch.params,
                      request: makeActionRequest(),
                      context: fetchContext,
                    })
                  )
                : Promise.resolve(undefined);
          return route.clientAction({
            params: targetMatch.params,
            request: makeActionRequest(),
            serverAction: serverAction as () => Promise<never>,
            context: fetchContext,
          });
        }
        if (route.hasServerAction) return fetchServerAction();
        return route.action!({
          params: targetMatch.params,
          request: makeActionRequest(),
          context: fetchContext,
        });
      });
    }
  );

  if (own.signal.aborted || store.disposed) return;

  if ('error' in mwResult) return fail(mwResult.error, mwResult.index);

  if ('redirect' in mwResult) {
    outcome = { redirect: mwResult.redirect };
  }

  if ('error' in outcome) {
    return fail(outcome.error, matches.indexOf(targetMatch));
  }

  // Mutation succeeded (value or redirect): clear cached loaders & abort preloads.
  router.invalidate(undefined, { revalidate: false });

  if ('redirect' in outcome) {
    return handleFetcherRedirect(
      router,
      store,
      rec,
      own,
      outcome.redirect,
      targetLocation,
      submission
    );
  }

  // Expose action result and transition to 'loading' while active loaders revalidate.
  setRecordSnapshot(store, rec, {
    key,
    state: 'loading',
    data: outcome.value,
    ...submission,
  });

  // Never abort an in-flight user navigation back to the old URL: wait for it
  // to commit, then revalidate the committed destination with fresh data.
  if (router.state.navigation.state !== 'idle') {
    await waitForIdle(router, own.signal);
    if (own.signal.aborted || store.disposed) return;
  }

  const cur = router.state.location;
  await startNavigation(
    createLocation(cur.pathname + cur.search + cur.hash, cur.state),
    'REPLACE',
    {
      preventScrollReset: true,
      forceRevalidate: true,
      actionData: router.state.actionData,
      revalidation: {
        ...submission,
        actionResult: outcome.value,
        actionStatus: outcome.status ?? 200,
      },
    }
  );

  if (own.signal.aborted || store.disposed) return;

  clearFetcherOp(rec, own);
  setRecordSnapshot(store, rec, idleSnapshot(key, outcome.value));
};

const makeFetcherForm = (
  router: Router,
  submitWithContext: (
    target: SubmitTarget,
    options: FetcherSubmitOptions,
    context: RouteContext | undefined
  ) => Promise<void>
) => {
  const Form = mount<FetcherFormProps>((renew, props, children) => {
    const key = getComponentKey() as CompKey;
    let context = currentContext();
    if (context && context.router !== router) context = undefined;

    if (!context) {
      mountReadyCallback(() => {
        const found = findContext(key);
        if (found && found.router === router) {
          context = found;
          renew();
        }
      });
    }

    return () => {
      const { method = 'get', action, encType, onSubmit, ...rest } = props;
      const target = resolveActionTarget(router, context, action, method);
      const htmlMethod = method.toLowerCase() === 'get' ? 'get' : 'post';

      const handleSubmit = (event: SubmitEvent) => {
        if (onSubmit) onSubmit(event);
        if (event.defaultPrevented) return;
        const form = event.currentTarget as HTMLFormElement;
        const submitter = (event as SubmitEvent).submitter || null;
        const formTarget =
          submitter?.getAttribute('formtarget') ||
          (rest.target as string | undefined);
        if (formTarget && formTarget !== '_self') return;
        event.preventDefault();
        const submitterMethod =
          (submitter?.getAttribute('formmethod') as FormMethod | null) ||
          method;
        const submitterAction = submitter?.getAttribute('formaction');
        const submitterEncType =
          (submitter?.getAttribute('formenctype') as FormEncType | null) ||
          encType;
        const resolvedAction =
          submitterAction != null
            ? resolveTo(
                router,
                context,
                stripActionBasename(submitterAction, router.basename)
              )
            : resolveActionTarget(router, context, action, submitterMethod);

        submitWithContext(
          form,
          {
            method: submitterMethod,
            action: resolvedAction,
            encType: submitterEncType,
            submitter,
          },
          context
        );
      };

      return h(
        'form',
        {
          ...rest,
          method: htmlMethod,
          action: router.createHref(target),
          ...(encType ? { enctype: encType } : null),
          onSubmit: handleSubmit,
        },
        ...(children as MiddleStateWDom[])
      );
    };
  });
  // Made anew for each fetcher, so no list can name it for the tools.
  (Form as { displayName?: string }).displayName = 'FetcherForm';
  return Form;
};

export type FetcherForm = ReturnType<typeof makeFetcherForm>;

export type Fetcher<T = unknown> = FetcherSnapshot<T> & {
  load(href: string): Promise<void>;
  submit(target: SubmitTarget, options?: FetcherSubmitOptions): Promise<void>;
  Form: FetcherForm;
};

/**
 * Bound fetcher factory used by both `useFetcher()` and `createRouterHooks(router)`
 * (DC-36, #160). Follows RQ-17 setup-once read contract: live getters expose
 * accurate state from the first render, `mountCallback` subscribes/catches up
 * and refcounts shared `{ key }` entries, and unmount aborts/cleans up when
 * no subscribers remain.
 */
export const fetcherFor = <T = unknown>(
  router: Router,
  options?: UseFetcherOptions
): Fetcher<T> => {
  try {
    if (process.env.NODE_ENV === 'development') {
      if (!options?.key) {
        reportLateHook(
          'useFetcher',
          getComponentKey(),
          'this one starts empty on every draw, and nothing draws what it gets'
        );
      }
    }
  } catch {
    // No build-time environment.
  }
  const renew = useRenew();
  const compKey = getComponentKey();
  const initialContext = currentContext();
  const isServer = !routerInternals.get(router);
  const store = isServer ? null : getStore(router);
  const fetcherKey =
    options?.key ?? (store ? `__fetcher_${++store.nextId}` : '__fetcher_ssr');

  const getContext = (): RouteContext | undefined => {
    const found = compKey ? findContext(compKey) : undefined;
    if (found && found.router === router) return found;
    return initialContext && initialContext.router === router
      ? initialContext
      : undefined;
  };

  const currentSnapshot = (): FetcherSnapshot<T> => {
    const rec = store?.entries.get(fetcherKey);
    return (
      rec ? rec.snapshot : idleSnapshot(fetcherKey)
    ) as FetcherSnapshot<T>;
  };

  let seen = currentSnapshot();
  let unmounted = false;

  if (store) {
    mountCallback(() => {
      unmounted = false;
      const rec = ensureRecord(store, fetcherKey);
      rec.refs += 1;
      const update = () => {
        const next = currentSnapshot();
        if (next !== seen) {
          seen = next;
          renew();
        }
      };
      rec.listeners.add(update);
      update();
      return () => {
        unmounted = true;
        rec.listeners.delete(update);
        rec.refs -= 1;
        if (rec.refs <= 0) {
          if (rec.controller) {
            rec.controller.abort();
            rec.controller = null;
          }
          const wasTouched = rec.touched;
          if (store.entries.get(fetcherKey) === rec) {
            store.entries.delete(fetcherKey);
          }
          if (wasTouched) notifyAll(store);
        }
      };
    });
  }

  const submitWithContext = (
    target: SubmitTarget,
    submitOptions: FetcherSubmitOptions = {},
    context: RouteContext | undefined
  ) => {
    if (!store) {
      return Promise.reject(
        new Error('fetcher.submit() cannot run in a server render.')
      );
    }
    if (unmounted || store.disposed) return Promise.resolve();
    return runFetcherSubmit(
      router,
      store,
      fetcherKey,
      target,
      submitOptions,
      context
    );
  };

  const load = (href: string) => {
    if (!store) {
      return Promise.reject(
        new Error('fetcher.load() cannot run in a server render.')
      );
    }
    if (unmounted || store.disposed) return Promise.resolve();
    const target = resolveTo(router, getContext(), href);
    return runFetcherLoad(router, store, fetcherKey, target);
  };

  const submit = (
    target: SubmitTarget,
    submitOptions: FetcherSubmitOptions = {}
  ) => submitWithContext(target, submitOptions, getContext());

  const Form = makeFetcherForm(router, submitWithContext);

  return {
    get key() {
      return fetcherKey;
    },
    get state() {
      return currentSnapshot().state;
    },
    get data() {
      return currentSnapshot().data;
    },
    get formMethod() {
      return currentSnapshot().formMethod;
    },
    get formAction() {
      return currentSnapshot().formAction;
    },
    get formEncType() {
      return currentSnapshot().formEncType;
    },
    get formData() {
      return currentSnapshot().formData;
    },
    load,
    submit,
    Form,
  };
};

const sameSnapshots = (a: FetcherSnapshot[], b: FetcherSnapshot[]) =>
  a.length === b.length && a.every((item, i) => item === b[i]);

/** Bound `useFetchers()` factory for `createRouterHooks(router)` and public `useFetchers()`. */
export const fetchersFor = (
  router: Router
): { readonly value: FetcherSnapshot[] } => {
  const renew = useRenew();
  const store = routerInternals.get(router) ? getStore(router) : null;
  const box = { value: store ? listSnapshots(store) : [] };

  if (store) {
    mountCallback(() => {
      const update = () => {
        const next = listSnapshots(store);
        if (!sameSnapshots(box.value, next)) {
          box.value = next;
          renew();
        }
      };
      store.allListeners.add(update);
      update();
      return () => {
        store.allListeners.delete(update);
      };
    });
  }

  return box;
};

/**
 * Non-navigation mutations and data loads (DC-36, #160).
 * Tree-shakes to 0B when unused.
 */
export const useFetcher = <T = unknown>(
  options?: UseFetcherOptions
): Fetcher<T> => fetcherFor<T>(routerOf('useFetcher'), options);

/**
 * Reactive list of all active fetchers on the current router (DC-36, #160).
 * Tree-shakes to 0B when unused.
 */
export const useFetchers = (): { readonly value: FetcherSnapshot[] } =>
  fetchersFor(routerOf('useFetchers'));
