import { ErrorResponse, notFound } from './errors';
import { createLocation } from './history';
import { createPath, resolvePath } from './path';
import { stripActionBasename } from './context';
import { RouterContextProvider } from './route-context';
import {
  DATA_PARAM,
  IDLE,
  appPathname,
  boundaryIndex,
  loadLazy,
  readDataPayload,
  redirectUrl,
  revive,
  routerInternals,
  runClientMiddleware,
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

/**
 * Picks which matched route handles a non-GET action submission (DC-35, #149):
 * `?index` targets the matched index route; otherwise any ancestor layout at
 * the same pathname with an action beats its index child (including across
 * pathless layouts), else deepest route with an action wins.
 */
export const findActionMatch = (
  matches: DataRouteMatch[],
  search: string,
  hasAction: (route: DataRoute) => boolean
): DataRouteMatch | undefined => {
  const last = matches[matches.length - 1];
  if (new URLSearchParams(search).getAll('index').includes('')) {
    return last && last.route.index && hasAction(last.route) ? last : undefined;
  }
  if (last && last.route.index) {
    for (let i = matches.length - 2; i >= 0; i--) {
      if (matches[i].pathname !== last.pathname) break;
      if (hasAction(matches[i].route)) return matches[i];
    }
  }
  for (let i = matches.length - 1; i >= 0; i--) {
    if (hasAction(matches[i].route)) return matches[i];
  }
  return undefined;
};

export const methodNotAllowed = (method: string, target: string) =>
  new ErrorResponse(
    405,
    'Method Not Allowed',
    new Error(`No route action handles ${method} "${target}"`),
    true
  );

const isTag = (el: unknown, tags: string[]): el is HTMLElement =>
  !!el &&
  typeof el === 'object' &&
  typeof (el as { tagName?: unknown }).tagName === 'string' &&
  tags.includes((el as HTMLElement).tagName.toUpperCase());

const isSubmitButton = (el: HTMLElement | null): boolean => {
  if (!el) return false;
  const tag = el.tagName.toUpperCase();
  const type = (el.getAttribute('type') || '').toLowerCase();
  if (tag === 'BUTTON') return type !== 'button' && type !== 'reset';
  if (tag === 'INPUT') return type === 'submit' || type === 'image';
  return false;
};

export const extractSubmission = (
  target: SubmitTarget,
  basename: string,
  options: SubmitOptions = {}
): {
  formMethod: Uppercase<FormMethod>;
  formEncType: FormEncType;
  formData: FormData;
  action?: To;
} => {
  let form: HTMLFormElement | null = null;
  let submitter: HTMLElement | null = options.submitter || null;
  let standaloneControl: HTMLButtonElement | HTMLInputElement | null = null;
  let formData: FormData;

  if (isTag(target, ['FORM'])) {
    form = target as HTMLFormElement;
  } else if (isTag(target, ['BUTTON', 'INPUT'])) {
    const control = target as unknown as HTMLButtonElement | HTMLInputElement;
    form = control.form || null;
    if (isSubmitButton(target)) {
      submitter = target;
    } else if (!form) {
      standaloneControl = control;
    }
  }

  if (form) {
    formData = new FormData(form);
    if (
      submitter &&
      isSubmitButton(submitter) &&
      (submitter as HTMLButtonElement).name &&
      !(submitter as HTMLButtonElement).disabled
    ) {
      formData.append(
        (submitter as HTMLButtonElement).name,
        (submitter as HTMLButtonElement).value || ''
      );
    }
  } else if (submitter) {
    formData = new FormData();
    if (
      (submitter as HTMLButtonElement).name &&
      !(submitter as HTMLButtonElement).disabled
    ) {
      formData.append(
        (submitter as HTMLButtonElement).name,
        (submitter as HTMLButtonElement).value || ''
      );
    }
  } else if (standaloneControl) {
    formData = new FormData();
    const type = (standaloneControl.getAttribute('type') || '').toLowerCase();
    const isCheckable = type === 'checkbox' || type === 'radio';
    if (
      standaloneControl.name &&
      !standaloneControl.disabled &&
      (!isCheckable || (standaloneControl as HTMLInputElement).checked)
    ) {
      formData.append(standaloneControl.name, standaloneControl.value || '');
    }
  } else if (target instanceof FormData) {
    formData = target;
  } else if (target instanceof URLSearchParams) {
    formData = new FormData();
    target.forEach((v, k) => formData.append(k, v));
  } else if (target && typeof target === 'object') {
    formData = new FormData();
    for (const [k, v] of Object.entries(target)) {
      if (Array.isArray(v)) v.forEach(item => formData.append(k, String(item)));
      else if (v != null) formData.append(k, String(v));
    }
  } else {
    formData = new FormData();
  }

  const rawMethod =
    options.method ||
    submitter?.getAttribute('formmethod') ||
    form?.getAttribute('method') ||
    'get';
  const rawEncType =
    options.encType ||
    submitter?.getAttribute('formenctype') ||
    form?.getAttribute('enctype') ||
    'application/x-www-form-urlencoded';
  const domAction =
    submitter?.getAttribute('formaction') ??
    form?.getAttribute('action') ??
    undefined;
  const action =
    options.action ??
    (domAction ? stripActionBasename(domAction, basename) : undefined);

  return {
    formMethod: rawMethod.toUpperCase() as Uppercase<FormMethod>,
    formEncType: rawEncType as FormEncType,
    formData,
    action: action || undefined,
  };
};

export const makeRequestBody = (
  formData: FormData,
  encType: FormEncType
): { body: BodyInit; headers?: Record<string, string> } => {
  if (encType === 'multipart/form-data') return { body: formData };
  if (encType === 'text/plain') {
    const lines: string[] = [];
    formData.forEach((v, k) =>
      lines.push(`${k}=${typeof v === 'string' ? v : v.name}`)
    );
    return {
      body: lines.join('\r\n'),
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    };
  }
  const params = new URLSearchParams();
  formData.forEach((v, k) =>
    params.append(k, typeof v === 'string' ? v : v.name)
  );
  return { body: params };
};

export const hasAnyAction = (r: DataRoute) =>
  !!(r.action || r.clientAction || r.hasServerAction);

/**
 * Programmatically submits a form or data payload against `router` (DC-35, #149).
 * Lives in its own module so apps without forms/actions pay 0B for submission logic.
 */
export const submit = async (
  router: Router,
  target: SubmitTarget,
  options: SubmitOptions = {}
): Promise<void> => {
  const internal = routerInternals.get(router);
  if (!internal) {
    throw new Error('submit() cannot run in a server render.');
  }
  const {
    h: history,
    f: fetchOption,
    m: match,
    r: resolveTarget,
    b: beginOp,
    c: clearController,
    e: emit,
    s: startNavigation,
  } = internal;
  const { basename } = router;

  const {
    formMethod,
    formEncType,
    formData,
    action: rawAction,
  } = extractSubmission(target, basename, options);

  if (formMethod === 'GET') {
    const params = new URLSearchParams();
    formData.forEach((v, k) =>
      params.append(k, typeof v === 'string' ? v : v.name)
    );
    const basePath =
      rawAction != null
        ? resolvePath(rawAction, appPathname(basename, router.state.location))
        : {
            pathname: appPathname(basename, router.state.location),
            search: '',
            hash: '',
          };
    const query = params.toString();
    return router.navigate(
      {
        pathname: basePath.pathname,
        search: query ? `?${query}` : '',
        hash: basePath.hash,
      },
      {
        replace: options.replace,
        preventScrollReset: options.preventScrollReset,
        viewTransition: options.viewTransition,
      }
    );
  }

  const targetPath =
    rawAction != null
      ? resolveTarget(rawAction)
      : {
          pathname: router.state.location.pathname,
          search: router.state.location.search,
          hash: router.state.location.hash,
        };
  const targetLocation = createLocation(targetPath);
  const formAction =
    appPathname(basename, targetLocation) + targetLocation.search;
  const submission: NavigationSubmission = {
    formMethod,
    formAction,
    formEncType,
    formData,
  };

  const own = beginOp();

  emit(
    {
      navigation: {
        state: 'submitting',
        location: targetLocation,
        ...submission,
      },
    },
    false
  );

  const errorBoundaryId = (
    targetMatches: DataRouteMatch[],
    targetIndex: number
  ) => {
    const targetId = targetMatches[targetIndex]?.route.id;
    const current = router.state.matches;
    const inCurrent = current.findIndex(m => m.route.id === targetId);
    if (inCurrent !== -1) {
      return current[boundaryIndex(current, inCurrent)].route.id;
    }
    return current.length
      ? current[boundaryIndex(current, 0)].route.id
      : targetMatches[boundaryIndex(targetMatches, targetIndex)].route.id;
  };

  const matches = match(targetLocation);
  if (!matches) {
    clearController(own);
    const current = router.state.matches;
    const bId = current.length
      ? current[boundaryIndex(current, 0)].route.id
      : '__root__';
    emit(
      {
        errors: { [bId]: notFound(targetLocation.pathname) },
        actionData: null,
        navigation: IDLE,
      },
      true
    );
    return;
  }

  if (matches.some(m => m.route.lazy)) {
    const lazyOutcomes = await Promise.all(
      matches.map(m => settle(() => loadLazy(m.route)))
    );
    if (own.signal.aborted) return;
    const errIdx = lazyOutcomes.findIndex(o => 'error' in o);
    if (errIdx !== -1) {
      clearController(own);
      emit(
        {
          errors: {
            [errorBoundaryId(matches, errIdx)]: (
              lazyOutcomes[errIdx] as { error: unknown }
            ).error,
          },
          actionData: null,
          navigation: IDLE,
        },
        true
      );
      return;
    }
  }

  const targetMatch = findActionMatch(
    matches,
    targetLocation.search,
    hasAnyAction
  );
  if (!targetMatch) {
    clearController(own);
    emit(
      {
        errors: {
          [errorBoundaryId(matches, matches.length - 1)]: methodNotAllowed(
            formMethod,
            formAction
          ),
        },
        actionData: null,
        navigation: IDLE,
      },
      true
    );
    return;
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
  const actionContext = new RouterContextProvider();
  let outcome: Outcome = { value: undefined };
  const mwResult = await runClientMiddleware(
    matches,
    makeActionRequest(),
    actionContext,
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
                      context: actionContext,
                    })
                  )
                : Promise.resolve(undefined);
          return route.clientAction({
            params: targetMatch.params,
            request: makeActionRequest(),
            serverAction: serverAction as () => Promise<never>,
            context: actionContext,
          });
        }
        if (route.hasServerAction) return fetchServerAction();
        return route.action!({
          params: targetMatch.params,
          request: makeActionRequest(),
          context: actionContext,
        });
      });
    }
  );

  if (own.signal.aborted) return;

  if ('error' in mwResult) {
    clearController(own);
    emit(
      {
        errors: {
          [errorBoundaryId(matches, mwResult.index)]: mwResult.error,
        },
        actionData: null,
        navigation: IDLE,
      },
      true
    );
    return;
  }

  if ('redirect' in mwResult) {
    outcome = { redirect: mwResult.redirect };
  }

  if ('error' in outcome) {
    clearController(own);
    emit(
      {
        errors: {
          [errorBoundaryId(matches, matches.indexOf(targetMatch))]:
            outcome.error,
        },
        actionData: null,
        navigation: IDLE,
      },
      true
    );
    return;
  }

  // Mutation succeeded (value or redirect): clear cached loaders & abort preloads.
  router.invalidate(undefined, { revalidate: false });
  clearController(own);

  if ('redirect' in outcome) {
    const url = redirectUrl(
      outcome.redirect,
      basename,
      history.origin,
      targetLocation
    );
    if (url.origin !== history.origin) {
      if (typeof window !== 'undefined') window.location.replace(url.href);
      return;
    }
    const nextPath = url.pathname + url.search + url.hash;
    const replace =
      options.replace == null
        ? nextPath === createPath(router.state.location)
        : options.replace;
    return startNavigation(
      createLocation(nextPath),
      replace ? 'REPLACE' : 'PUSH',
      {
        redirects: 1,
        forceRevalidate: true,
        preventScrollReset: options.preventScrollReset,
        viewTransition: options.viewTransition,
        submission,
        revalidation: {
          ...submission,
          actionStatus: outcome.redirect.status,
        },
      }
    );
  }

  const cur = router.state.location;
  return startNavigation(
    createLocation(cur.pathname + cur.search + cur.hash, cur.state),
    'REPLACE',
    {
      preventScrollReset: options.preventScrollReset ?? true,
      viewTransition: options.viewTransition,
      forceRevalidate: true,
      actionData: { [targetMatch.route.id]: outcome.value },
      submission,
      revalidation: {
        ...submission,
        actionResult: outcome.value,
        actionStatus: outcome.status ?? 200,
      },
    }
  );
};
