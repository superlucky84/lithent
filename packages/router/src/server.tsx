import { mount } from 'lithent';
import { drawRoute } from './components';
import { renderErrorHandlers, scrollScripts } from './context';
import { DataWithResponseInit, isRouteErrorResponse } from './errors';
import { createLocation } from './history';
import type { Location } from './history';
import { matchRoutes } from './match';
import { findActionMatch, methodNotAllowed } from './action';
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
  runLoaders,
  serverRendered,
  settle,
  toDataRoutes,
} from './router';
import type { DataRouteMatch, RouteObject, Router } from './router';
import type { RouteManifest } from './vite';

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

/** The result of a query: what the request matched, its data and status. */
export type StaticHandlerContext = {
  basename: string;
  location: Location;
  matches: DataRouteMatch[];
  loaderData: Record<string, unknown>;
  actionData: Record<string, unknown> | null;
  searchData: Record<string, unknown>;
  errors: Record<string, unknown> | null;
  /** 200, the status of the error drawn, or 500; a render error drawn sets 500. */
  statusCode: number;
};

export type StaticHandler = {
  /** A redirect or `?_data=` JSON data response comes back as a `Response`; anything else as the context to draw. */
  query(request: Request): Promise<StaticHandlerContext | Response>;
};

const jsonDataResponse = (
  body: unknown,
  status: number,
  extraHeaders?: Headers
) => {
  const headers = new Headers();
  if (extraHeaders) {
    extraHeaders.forEach((value, key) => {
      const lower = key.toLowerCase();
      if (
        lower !== 'location' &&
        lower !== 'content-type' &&
        lower !== 'content-length' &&
        lower !== 'set-cookie'
      ) {
        headers.append(key, value);
      }
    });
    const cookies =
      typeof (extraHeaders as Headers & { getSetCookie?: () => string[] })
        .getSetCookie === 'function'
        ? (
            extraHeaders as Headers & { getSetCookie: () => string[] }
          ).getSetCookie()
        : extraHeaders.has('set-cookie')
          ? [extraHeaders.get('set-cookie')!]
          : [];
    for (const cookie of cookies) headers.append('Set-Cookie', cookie);
  }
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
        return {
          basename,
          location,
          ...nf,
          statusCode: 404,
        };
      }

      const requestedIds = isDataRequest
        ? new Set(dataParam.split(',').filter(Boolean))
        : null;

      let actionData: Record<string, unknown> | null = null;
      let actionStatus: number | undefined;

      if (isMutation) {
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
                  actionData: null,
                  errors: serializeErrors({ [errId]: err }),
                },
                500
              );
            }
            const bId = matches[boundaryIndex(matches, errIdx)].route.id;
            return {
              basename,
              location,
              matches,
              loaderData: {},
              actionData: null,
              searchData: {},
              errors: { [bId]: err },
              statusCode: 500,
            };
          }
        }

        const targetMatch =
          isDataRequest && requestedIds && requestedIds.size > 0
            ? matches.find(
                m => requestedIds.has(m.route.id) && !!m.route.action
              )
            : findActionMatch(matches, effectiveUrl.search, r => !!r.action);

        const renderActionError = async (
          error: unknown,
          matchIndex: number
        ) => {
          const status = isRouteErrorResponse(error) ? error.status : 500;
          if (isDataRequest) {
            return jsonDataResponse(
              {
                __lithentData: true,
                actionData: null,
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
          const getReq = makeGetRequest(effectiveUrl, request);
          const outcomes = await runLoaders(
            matches,
            getReq,
            (_m, i) => i < bIdx,
            searchData
          );
          const redirect = redirectOf(outcomes);
          if (redirect) {
            return toRedirectResponse(
              redirect,
              basename,
              effectiveUrl,
              location,
              false
            );
          }
          const { loaderData, errors: loaderErrors } = collect(
            matches,
            outcomes,
            {}
          );
          const merged: Record<string, unknown> = { ...(loaderErrors || {}) };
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
            statusCode: isRouteErrorResponse(first) ? first.status : 500,
          };
        };

        if (!targetMatch) {
          return renderActionError(
            methodNotAllowed(
              method,
              effectiveUrl.pathname + effectiveUrl.search
            ),
            matches.length - 1
          );
        }

        let actionHeaders: Headers | undefined;
        const actionOutcome = await settle(async () => {
          const raw = await targetMatch.route.action!({
            params: targetMatch.params,
            request: effectiveRequest,
          });
          if (raw instanceof Response) actionHeaders = raw.headers;
          else if (raw instanceof DataWithResponseInit && raw.init.headers) {
            actionHeaders = new Headers(raw.init.headers);
          }
          return raw;
        });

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
          return renderActionError(
            actionOutcome.error,
            matches.indexOf(targetMatch)
          );
        }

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
            actionHeaders
          );
        }

        effectiveRequest = makeGetRequest(effectiveUrl, request);
      }

      const searchData: Record<string, unknown> = {};
      const outcomes = await runLoaders(
        matches,
        effectiveRequest,
        m =>
          requestedIds && requestedIds.size > 0
            ? requestedIds.has(m.route.id)
            : true,
        searchData
      );
      const redirect = redirectOf(outcomes);
      if (redirect) {
        return toRedirectResponse(
          redirect,
          basename,
          effectiveUrl,
          location,
          isDataRequest
        );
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

      const { loaderData, errors } = collect(matches, outcomes, {});
      const first = errors && errors[Object.keys(errors)[0]];
      return {
        basename,
        location,
        matches,
        loaderData,
        actionData,
        searchData,
        errors,
        statusCode: errors
          ? isRouteErrorResponse(first)
            ? first.status
            : 500
          : actionStatus || 200,
      };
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

const staticRouter = (context: StaticHandlerContext): Router => {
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
  // A route component that throws while the page is drawn: its error view is
  // drawn in place, and the response is a server error.
  renderErrorHandlers.set(router, () => {
    if (context.statusCode < 500) context.statusCode = 500;
  });
  return router;
};

/** Draws one request's context, the same tree `RouterProvider` hydrates. */
export const StaticRouterProvider = /*#__PURE__*/ mount<{
  context: StaticHandlerContext;
}>((_renew, props) => {
  const router = staticRouter(props.context);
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
  const modules = new Set<string>();
  const styles = new Set<string>();
  for (const { route } of context.matches) {
    const entry = manifest[route.id];
    if (!entry) continue;
    [entry.file, ...entry.imports].forEach(file => modules.add(base + file));
    entry.css.forEach(file => styles.add(base + file));
  }
  return { modules: [...modules], styles: [...styles] };
};
