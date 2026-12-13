import { mount } from 'lithent';
import { drawRoute } from './components';
import { renderErrorHandlers, scriptPayloads, scrollScripts } from './context';
import {
  DataWithResponseInit,
  ErrorResponse,
  isRedirectResponse,
  isRouteErrorResponse,
  readBody,
} from './errors';
import { createLocation } from './history';
import type { Location } from './history';
import { matchRoutes } from './match';
import { findActionMatch, methodNotAllowed } from './action';
import { discardBody } from './response';
import { RouterContextProvider } from './route-context';
import {
  DATA_PARAM,
  IDLE,
  KEEP,
  boundaryIndex,
  collect,
  hrefFrom,
  loadLazy,
  normalizeBasename,
  notFoundState,
  redirectOf,
  redirectUrl,
  parseRawSearch,
  runSearchValidator,
  serverRendered,
  settle,
  toDataRoutes,
} from './router';
import type {
  DataRouteMatch,
  MiddlewareFunction,
  Outcome,
  RouteObject,
  Router,
} from './router';
import type { RouteManifest } from './vite';

export { createCookie } from './cookie';
export {
  createCookieSessionStorage,
  createMemorySessionStorage,
} from './session';
export type {
  Session,
  SessionStorage,
  CookieSessionStorage,
  MemorySessionStorageOptions,
} from './session';
export type { Cookie, CookieOptions, CookieSerializeOptions } from './cookie';

// `@lithent/router/server`: one request's data, drawn and handed to the
// browser (docs/router DESIGN §9.1). Nothing here is global: every request
// gets its own context, passed down through props (DC-10).

const production = () =>
  typeof process !== 'undefined' &&
  !!process.env &&
  process.env.NODE_ENV === 'production';

const serializeErrors = (
  errors: Record<string, unknown> | null
): Record<string, unknown> | null => {
  if (!errors) return null;
  const out: Record<string, unknown> = {};
  for (const id in errors) {
    const error = errors[id];
    out[id] = isRouteErrorResponse(error)
      ? {
          __type: 'RouteErrorResponse',
          status: error.status,
          statusText: error.statusText,
          data: error.data instanceof Error ? error.data.message : error.data,
          internal: error.internal,
        }
      : error instanceof Error
        ? {
            __type: 'Error',
            message: production() ? 'Unexpected Server Error' : error.message,
          }
        : error;
  }
  return out;
};

/** The result of a query: what the request matched, its data, headers and status. */
export type StaticHandlerContext = {
  errorSources?: Record<string, string>;
  basename: string;
  location: Location;
  matches: DataRouteMatch[];
  loaderData: Record<string, unknown>;
  actionData: Record<string, unknown> | null;
  searchData: Record<string, unknown>;
  errors: Record<string, unknown> | null;
  /** Response headers collected from middleware and route handlers (DC-39, #163). */
  headers: Headers;
  /** 200, the status of the error drawn, or 500; a render error drawn sets 500. */
  statusCode: number;
};

export type StaticHandler = {
  /** A resource, redirect, middleware `Response`, or `?_data=` JSON data response comes back as a `Response`; anything else as the context to draw. */
  query(request: Request): Promise<StaticHandlerContext | Response>;
};

const getSetCookies = (headers: Headers): string[] =>
  typeof (headers as Headers & { getSetCookie?: () => string[] })
    .getSetCookie === 'function'
    ? (headers as Headers & { getSetCookie: () => string[] }).getSetCookie()
    : headers.has('set-cookie')
      ? [headers.get('set-cookie')!]
      : [];

const appendCookies = (from: Headers, to: Headers) => {
  for (const cookie of getSetCookies(from)) to.append('Set-Cookie', cookie);
};

const mergeHeaders = (from: Headers, to: Headers, skip?: Set<string>) => {
  from.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower === 'set-cookie' || (skip && skip.has(lower))) return;
    to.append(key, value);
  });
  appendCookies(from, to);
};

const DATA_SKIP_HEADERS = new Set([
  'location',
  'content-type',
  'content-length',
]);

const jsonDataResponse = (
  body: unknown,
  status: number,
  extraHeaders?: Headers
) => {
  const headers = new Headers();
  if (extraHeaders) mergeHeaders(extraHeaders, headers, DATA_SKIP_HEADERS);
  headers.set('Content-Type', 'application/json; charset=utf-8');
  headers.set('X-Lithent-Router-Data', '1');
  return new Response(JSON.stringify(body), { status, headers });
};

const toRedirectResponse = (
  redirect: Response,
  basename: string,
  effectiveUrl: URL,
  location: Location,
  isDataRequest: boolean
) => {
  if (isDataRequest) {
    return jsonDataResponse(
      {
        __lithentData: true,
        redirect: {
          location: redirect.headers.get('Location') || '/',
          status: redirect.status,
        },
      },
      200,
      redirect.headers
    );
  }
  const target = redirectUrl(redirect, basename, effectiveUrl.origin, location);
  const locationHeader =
    target.origin === effectiveUrl.origin
      ? target.pathname + target.search + target.hash
      : target.href;
  const headers = new Headers(redirect.headers);
  headers.set('Location', locationHeader);
  return new Response(null, { status: redirect.status, headers });
};

const makeGetRequest = (effectiveUrl: URL, request: Request) => {
  const headers = new Headers();
  request.headers.forEach((value, key) => {
    const lower = key.toLowerCase();
    if (lower !== 'content-type' && lower !== 'content-length') {
      headers.append(key, value);
    }
  });
  return new Request(effectiveUrl.href, {
    method: 'GET',
    headers,
    signal: request.signal,
  });
};

const normalizeThrownError = async (error: unknown): Promise<unknown> => {
  if (error instanceof Response) {
    return new ErrorResponse(
      error.status || 500,
      error.statusText || '',
      await readBody(error)
    );
  }
  if (error instanceof DataWithResponseInit) {
    return new ErrorResponse(
      error.init.status || 500,
      error.init.statusText || '',
      error.data
    );
  }
  return error;
};

const headersOf = (value: unknown) =>
  value instanceof Response
    ? value.headers
    : value instanceof DataWithResponseInit && value.init.headers
      ? new Headers(value.init.headers)
      : undefined;

// Each child can replace a field without joining incompatible cache policies.
// Set-Cookie is a list of independent fields, never a comma-joined value.
const overlay = (parent: Headers, child: Headers) => {
  child.forEach((value, name) => {
    if (
      name !== 'set-cookie' &&
      name !== 'content-length' &&
      name !== 'content-encoding' &&
      name !== 'content-type'
    )
      parent.set(name, value);
  });
  appendCookies(child, parent);
};

type RouteHeaders = {
  loaderHeaders?: Headers;
  actionHeaders?: Headers;
  errorHeaders?: Headers;
  errorIndex?: number;
};

const documentHeaders = (
  matches: DataRouteMatch[],
  fields: RouteHeaders[],
  errors: StaticHandlerContext['errors']
) => {
  let parentHeaders = new Headers();
  for (const [index, { route }] of matches.entries()) {
    const {
      loaderHeaders = new Headers(),
      actionHeaders = new Headers(),
      errorHeaders = new Headers(),
    } = fields[index];
    if (route.headers) {
      const cookies = [
        parentHeaders,
        loaderHeaders,
        actionHeaders,
        errorHeaders,
      ].flatMap(getSetCookies);
      parentHeaders = new Headers(
        route.headers({
          parentHeaders,
          loaderHeaders,
          actionHeaders,
          errorHeaders,
        })
      );
      const present = new Set(getSetCookies(parentHeaders));
      for (const cookie of cookies) {
        if (!present.has(cookie)) parentHeaders.append('Set-Cookie', cookie);
      }
    } else {
      overlay(parentHeaders, loaderHeaders);
      overlay(parentHeaders, actionHeaders);
      overlay(parentHeaders, errorHeaders);
    }
    if (errors && Object.hasOwn(errors, route.id)) {
      // The action may already have committed a session below the boundary.
      for (const child of fields.slice(index + 1)) {
        if (child.actionHeaders)
          appendCookies(child.actionHeaders, parentHeaders);
      }
      break;
    }
  }
  return parentHeaders;
};

// A resource is kept out of loaderData even if a parent error wins.
type ServerOutcome = Outcome & { resource?: Response };

const createRequestHandlers = (
  matches: DataRouteMatch[],
  requestContext: RouterContextProvider,
  requestedIds: Set<string> | null
) => {
  const fields: RouteHeaders[] = matches.map(() => ({}));
  // A middleware exception after next() replaces the previous result.
  const resetForError = () => {
    fields.forEach((field, index) => {
      const cookies = new Headers();
      if (field.actionHeaders) appendCookies(field.actionHeaders, cookies);
      fields[index] = { actionHeaders: cookies };
    });
  };

  const captureError = (index: number, error: unknown) => {
    // Parallel failures may resolve in any order. Match collect()'s
    // first error in route order for each boundary.
    const boundary = fields[boundaryIndex(matches, index)];
    if (boundary.errorIndex == null || index < boundary.errorIndex) {
      boundary.errorIndex = index;
      boundary.errorHeaders = headersOf(error);
    }
  };

  // Only document requests can return a resource. Keep the body untouched
  // until that decision is made, since settle() normally consumes Responses.
  const runHandler = async (
    index: number,
    kind: 'loaderHeaders' | 'actionHeaders',
    run: () => unknown,
    resource: boolean
  ): Promise<ServerOutcome> => {
    try {
      const value = await run();
      if (resource && value instanceof Response && !isRedirectResponse(value)) {
        return { value: KEEP, resource: value };
      }
      const headers = headersOf(value);
      if (headers) fields[index][kind] = headers;
      return settle(() => value);
    } catch (error) {
      captureError(index, error);
      return settle(() => {
        throw error;
      });
    }
  };

  const runLoaders = async (
    active: DataRouteMatch[],
    req: Request,
    searchData: Record<string, unknown>,
    allowResource = false
  ) => {
    const raw = parseRawSearch(new URL(req.url).search);
    const last = active.length - 1;
    const load = (m: DataRouteMatch, i: number) =>
      runHandler(
        i,
        'loaderHeaders',
        async () => {
          const { validateSearch, loader, id } = m.route;
          let search: unknown;
          if (validateSearch) {
            search = await runSearchValidator(validateSearch, raw);
            searchData[id] = search;
          }
          if (!loader || (requestedIds?.size && !requestedIds.has(id)))
            return KEEP;
          return loader({
            params: m.params,
            request: req,
            search: search as never,
            context: requestContext,
          });
        },
        allowResource && i === last
      );

    // Resource modules need no parent page data. A component-less leaf
    // returning ordinary data still participates in normal SSR.
    if (
      allowResource &&
      !active[last].route.Component &&
      active[last].route.loader
    ) {
      const leaf = await load(active[last], last);
      if ('redirect' in leaf || leaf.resource) {
        return [leaf];
      }
      return [...(await Promise.all(active.slice(0, last).map(load))), leaf];
    }
    return Promise.all(active.map(load));
  };

  return { fields, captureError, resetForError, runHandler, runLoaders };
};

// Fetched responses have immutable headers. Share their original stream
// without buffering or teeing it when middleware needs writable headers.
const forMiddleware = (response: Response) =>
  response.type !== 'default' && response.status >= 200
    ? new Response(response.body, response)
    : response;

export const createStaticHandler = (
  routes: RouteObject[],
  { basename: givenBasename }: { basename?: string } = {}
): StaticHandler => {
  const basename = normalizeBasename(givenBasename);
  const dataRoutes = toDataRoutes(routes);

  return {
    async query(request) {
      const url = new URL(request.url);
      const dataParam = url.searchParams.get(DATA_PARAM);
      const isDataRequest = dataParam !== null;
      const method = request.method.toUpperCase();
      const isMutation = method !== 'GET' && method !== 'HEAD';

      let effectiveUrl = url;
      let effectiveRequest = request;
      if (isDataRequest) {
        effectiveUrl = new URL(url.href);
        effectiveUrl.searchParams.delete(DATA_PARAM);
        const init: RequestInit & { duplex?: 'half' } = {
          method: request.method,
          headers: request.headers,
          signal: request.signal,
        };
        if (isMutation && request.body) {
          init.body = request.body;
          init.duplex = 'half';
        }
        effectiveRequest = new Request(effectiveUrl.href, init);
      }

      const location = createLocation(
        effectiveUrl.pathname + effectiveUrl.search + effectiveUrl.hash,
        null,
        'default'
      );
      const matches = matchRoutes(dataRoutes, location, basename);
      if (!matches) {
        const nf = notFoundState(dataRoutes, location);
        if (isDataRequest) {
          return jsonDataResponse(
            {
              __lithentData: true,
              loaderData: {},
              actionData: null,
              errors: serializeErrors(nf.errors),
            },
            404
          );
        }
        // A cold framework request may not have imported the root module yet.
        const root = nf.matches[0].route;
        const loaded = await settle(() => loadLazy(root));
        const failed = 'error' in loaded;
        const errors = failed ? { [root.id]: loaded.error } : nf.errors;
        return {
          basename,
          location,
          ...nf,
          errors,
          headers: documentHeaders(nf.matches, [{}], errors),
          statusCode: failed ? 500 : 404,
        };
      }

      const requestedIds = isDataRequest
        ? new Set(dataParam.split(',').filter(Boolean))
        : null;

      // Load lazy route modules upfront so `middleware`, `action`, `loader`,
      // and `validateSearch` are visible before running the middleware chain.
      if (matches.some(m => m.route.lazy)) {
        const lazyOutcomes = await Promise.all(
          matches.map(m => settle(() => loadLazy(m.route)))
        );
        const errIdx = lazyOutcomes.findIndex(o => 'error' in o);
        if (errIdx !== -1) {
          const err = (lazyOutcomes[errIdx] as { error: unknown }).error;
          const errId = matches[errIdx].route.id;
          if (isDataRequest) {
            return jsonDataResponse(
              {
                __lithentData: true,
                ...(isMutation ? { actionData: null } : { loaderData: {} }),
                errors: serializeErrors({ [errId]: err }),
              },
              500
            );
          }
          const bId = matches[boundaryIndex(matches, errIdx)].route.id;
          const errors = { [bId]: err };
          return {
            basename,
            location,
            matches,
            loaderData: {},
            actionData: null,
            searchData: {},
            errors,
            headers: documentHeaders(
              matches,
              matches.map(() => ({})),
              errors
            ),
            statusCode: 500,
          };
        }
      }

      const requestContext = new RouterContextProvider();

      const { fields, captureError, resetForError, runHandler, runLoaders } =
        createRequestHandlers(matches, requestContext, requestedIds);

      // Both revalidation and error recovery can redirect after an action commits.
      const loaderRedirect = (redirect: Response) => {
        const response = toRedirectResponse(
          redirect,
          basename,
          effectiveUrl,
          location,
          isDataRequest
        );
        for (const { actionHeaders } of fields) {
          if (actionHeaders) appendCookies(actionHeaders, response.headers);
        }
        return response;
      };

      const renderBoundaryError = async (
        error: unknown,
        matchIndex: number
      ): Promise<StaticHandlerContext | Response> => {
        const status = isRouteErrorResponse(error) ? error.status : 500;
        if (isDataRequest) {
          return jsonDataResponse(
            {
              __lithentData: true,
              ...(isMutation ? { actionData: null } : { loaderData: {} }),
              errors: serializeErrors({
                [matches[matchIndex].route.id]: error,
              }),
            },
            status
          );
        }
        const bIdx = boundaryIndex(matches, matchIndex);
        const boundaryId = matches[bIdx].route.id;
        const searchData: Record<string, unknown> = {};
        const getReq = isMutation
          ? makeGetRequest(effectiveUrl, request)
          : effectiveRequest;
        const parentMatches = matches.slice(0, bIdx);
        const outcomes = parentMatches.length
          ? await runLoaders(parentMatches, getReq, searchData)
          : [];
        const redirect = redirectOf(outcomes);
        if (redirect) {
          return loaderRedirect(redirect);
        }
        const {
          loaderData,
          errorSources,
          errors: loaderErrors,
        } = collect(parentMatches, outcomes, {});
        const merged: Record<string, unknown> = loaderErrors || {};
        if (!(boundaryId in merged)) merged[boundaryId] = error;
        const first = merged[Object.keys(merged)[0]];
        return {
          basename,
          location,
          matches,
          loaderData,
          actionData: null,
          searchData,
          errors: merged,
          errorSources,
          headers: documentHeaders(matches, fields, merged),
          statusCode: isRouteErrorResponse(first) ? first.status : 500,
        };
      };

      const executeRoute = async (): Promise<
        StaticHandlerContext | Response
      > => {
        let actionData: Record<string, unknown> | null = null;
        let actionStatus: number | undefined;
        let loaderRequest = effectiveRequest;

        if (isMutation) {
          const targetMatch =
            isDataRequest && requestedIds && requestedIds.size > 0
              ? matches.find(
                  m => requestedIds.has(m.route.id) && !!m.route.action
                )
              : findActionMatch(matches, effectiveUrl.search, r => !!r.action);

          if (!targetMatch) {
            return renderBoundaryError(
              methodNotAllowed(
                method,
                effectiveUrl.pathname + effectiveUrl.search
              ),
              matches.length - 1
            );
          }

          const actionIndex = matches.indexOf(targetMatch);
          const actionOutcome = await runHandler(
            actionIndex,
            'actionHeaders',
            () =>
              targetMatch.route.action!({
                params: targetMatch.params,
                request: effectiveRequest,
                context: requestContext,
              }),
            !isDataRequest
          );

          if ('redirect' in actionOutcome) {
            return toRedirectResponse(
              actionOutcome.redirect,
              basename,
              effectiveUrl,
              location,
              isDataRequest
            );
          }
          if ('error' in actionOutcome) {
            return renderBoundaryError(actionOutcome.error, actionIndex);
          }

          if (actionOutcome.resource) return actionOutcome.resource;
          actionData = { [targetMatch.route.id]: actionOutcome.value };
          actionStatus = actionOutcome.status;

          if (isDataRequest) {
            return jsonDataResponse(
              {
                __lithentData: true,
                actionData,
                errors: null,
              },
              actionStatus || 200,
              fields[actionIndex].actionHeaders
            );
          }

          loaderRequest = makeGetRequest(effectiveUrl, request);
        }

        const searchData: Record<string, unknown> = {};
        const outcomes = await runLoaders(
          matches,
          loaderRequest,
          searchData,
          !isDataRequest && !isMutation
        );
        const resource = outcomes[outcomes.length - 1].resource;
        const redirect = redirectOf(outcomes);
        if (redirect) {
          discardBody(resource);
          return loaderRedirect(redirect);
        }

        if (isDataRequest) {
          const loaderData: Record<string, unknown> = {};
          let routeErrors: Record<string, unknown> | null = null;
          let firstError: unknown;
          outcomes.forEach((outcome, i) => {
            const { id } = matches[i].route;
            if ('error' in outcome) {
              routeErrors = routeErrors || {};
              routeErrors[id] = outcome.error;
              if (firstError === undefined) firstError = outcome.error;
            } else if ('value' in outcome && outcome.value !== KEEP) {
              loaderData[id] = outcome.value;
            }
          });
          const statusCode = routeErrors
            ? isRouteErrorResponse(firstError)
              ? firstError.status
              : 500
            : 200;
          return jsonDataResponse(
            {
              __lithentData: true,
              loaderData,
              errors: serializeErrors(routeErrors),
            },
            statusCode
          );
        }

        if (resource) {
          if (!outcomes.some(outcome => 'error' in outcome)) return resource;
          discardBody(resource);
        }
        const { loaderData, errors, errorSources } = collect(
          matches,
          outcomes,
          {}
        );
        const first = errors && errors[Object.keys(errors)[0]];
        return {
          basename,
          location,
          matches,
          loaderData,
          actionData,
          searchData,
          errors,
          errorSources,
          headers: documentHeaders(matches, fields, errors),
          statusCode: errors
            ? isRouteErrorResponse(first)
              ? first.status
              : 500
            : actionStatus || 200,
        };
      };

      const queue: {
        fn: MiddlewareFunction;
        match: DataRouteMatch;
        index: number;
      }[] = [];
      matches.forEach((m, index) => {
        if (m.route.middleware) {
          for (const fn of m.route.middleware) {
            queue.push({ fn, match: m, index });
          }
        }
      });

      if (!queue.length) return executeRoute();

      let innerContext: StaticHandlerContext | undefined;
      let carrier: Response | undefined;

      const wrapInner = (result: StaticHandlerContext | Response): Response => {
        if (result instanceof Response) {
          innerContext = undefined;
          carrier = undefined;
          return forMiddleware(result);
        }
        innerContext = result;
        carrier = new Response(null, {
          status: result.statusCode,
          headers: result.headers,
        });
        return carrier;
      };

      const dispatch = async (pos: number): Promise<Response> => {
        if (pos === queue.length) {
          return wrapInner(await executeRoute());
        }
        const item = queue[pos];
        let calledNext = false;
        let nextRes: Response | undefined;
        const next = async (): Promise<Response> => {
          if (!calledNext) {
            calledNext = true;
            nextRes = await dispatch(pos + 1);
          }
          return nextRes!;
        };
        try {
          const returned = await item.fn(
            {
              request: effectiveRequest,
              params: item.match.params,
              context: requestContext,
            },
            next
          );
          if (returned instanceof Response) {
            if (returned === carrier || returned === nextRes) {
              return returned;
            }
            if (isRedirectResponse(returned)) {
              discardBody(nextRes);
              innerContext = undefined;
              carrier = undefined;
              return toRedirectResponse(
                returned,
                basename,
                effectiveUrl,
                location,
                isDataRequest
              );
            }
            innerContext = undefined;
            carrier = undefined;
            return forMiddleware(returned);
          }
          if (!calledNext) return await next();
          return nextRes!;
        } catch (error) {
          discardBody(nextRes);
          if (isRedirectResponse(error)) {
            innerContext = undefined;
            carrier = undefined;
            return toRedirectResponse(
              error,
              basename,
              effectiveUrl,
              location,
              isDataRequest
            );
          }
          resetForError();
          captureError(item.index, error);
          const normalized = await normalizeThrownError(error);
          return wrapInner(await renderBoundaryError(normalized, item.index));
        }
      };

      const finalRes = await dispatch(0);
      if (innerContext && finalRes === carrier) {
        const synced = new Headers();
        mergeHeaders(finalRes.headers, synced);
        innerContext.headers = synced;
        return innerContext;
      }
      return finalRes;
    },
  };
};

const literal = (value: unknown) =>
  JSON.stringify(value).replace(/</g, '\\u003c');

/**
 * ScrollRestoration's inline script: restores the saved position as soon as
 * the page arrives, before hydration (DC-18). Without a key from `getKey` it
 * reads the entry's key from `history.state`, as the browser router writes it.
 */
const restoreScript = (storageKey: string, key: string | null) =>
  `(function(s,k){try{var p=JSON.parse(sessionStorage.getItem(s)||"{}")[k||(history.state&&history.state.key)||"default"];p&&scrollTo(p[0],p[1])}catch(e){}})(${literal(storageKey)},${literal(key)})`;

export type StaticRouterProviderProps = {
  context: StaticHandlerContext;
  /** Optional client entry module URL rendered by `<Scripts />` (DC-41). */
  entry?: string;
  /** Optional Vite route manifest (`lithent-router-manifest.json`) for `<Scripts />` modulepreload (DC-41). */
  manifest?: RouteManifest;
  /** Base URL prefix for manifest asset paths (default `'/'`). */
  assetsBase?: string;
  /** Optional CSP nonce propagated as default to `<Scripts />` and `<ScrollRestoration />` (DC-41). */
  nonce?: string;
};

const staticRouter = (
  context: StaticHandlerContext,
  options?: Omit<StaticRouterProviderProps, 'context'>
): Router => {
  const router: Router = {
    state: {
      location: context.location,
      matches: context.matches,
      loaderData: context.loaderData,
      actionData: context.actionData,
      searchData: context.searchData,
      errors: context.errors,
      navigation: IDLE,
      historyAction: 'POP',
      initialized: true,
      preventScrollReset: false,
    },
    basename: context.basename,
    routes: [],
    defaultPreload: 'none',
    preloadDelay: 50,
    subscribe: () => () => false,
    navigate: () =>
      Promise.reject(new Error('navigate() cannot run in a server render.')),
    createHref: to => hrefFrom(context.basename, context.location, to),
    invalidate: () => Promise.resolve(),
    preloadRoute: () => Promise.resolve(),
    ready: () => Promise.resolve(),
    dispose() {},
  };
  serverRendered.add(router);
  scrollScripts.set(router, restoreScript);
  scriptPayloads.set(router, {
    hydration: () => serializeHydrationData(context),
    modules: options?.manifest
      ? routeAssets(options.manifest, context, options.assetsBase).modules
      : [],
    entry: options?.entry,
    nonce: options?.nonce,
  });
  // A route component that throws while the page is drawn: its error view is
  // drawn in place, and the response is a server error.
  renderErrorHandlers.set(router, () => {
    if (context.statusCode < 500) context.statusCode = 500;
  });
  return router;
};

/** Draws one request's context, the same tree `RouterProvider` hydrates. */
export const StaticRouterProvider =
  /*#__PURE__*/ mount<StaticRouterProviderProps>((_renew, props) => {
    const router = staticRouter(props.context, {
      entry: props.entry,
      manifest: props.manifest,
      assetsBase: props.assetsBase,
      nonce: props.nonce,
    });
    return () => drawRoute(router, 0);
  });

/**
 * The context's data as a JavaScript literal for a `<script>`: safe inside
 * HTML (`<`, `>`, `&`, U+2028, U+2029 escaped). Errors keep their kind; an
 * `Error`'s message is hidden in production.
 */
export const serializeHydrationData = (context: StaticHandlerContext) => {
  const errors = serializeErrors(context.errors);
  return JSON.stringify({
    loaderData: context.loaderData,
    errorSources: context.errorSources,
    ...(context.actionData ? { actionData: context.actionData } : null),
    errors,
  }).replace(
    /[<>&\u2028\u2029]/g,
    c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
  );
};

/**
 * The client files a matched page needs, from the Vite plugin's manifest
 * (`lithent-router-manifest.json`): module scripts to preload, with what
 * they import, and stylesheets. Paths start with `base`.
 */
export const routeAssets = (
  manifest: RouteManifest,
  context: StaticHandlerContext,
  base = '/'
) => {
  const prefix = base.endsWith('/') ? base : `${base}/`;
  const modules = new Set<string>();
  const styles = new Set<string>();
  for (const { route } of context.matches) {
    const entry = manifest[route.id];
    if (!entry) continue;
    [entry.file, ...entry.imports].forEach(file => modules.add(prefix + file));
    entry.css.forEach(file => styles.add(prefix + file));
  }
  return { modules: [...modules], styles: [...styles] };
};
