import { mount } from 'lithent';
import { drawRoute } from './components';
import { renderErrorHandlers, scrollScripts } from './context';
import { isRouteErrorResponse } from './errors';
import { createLocation } from './history';
import type { Location } from './history';
import { matchRoutes } from './match';
import {
  DATA_PARAM,
  IDLE,
  KEEP,
  collect,
  hrefFrom,
  normalizeBasename,
  notFoundState,
  redirectOf,
  redirectUrl,
  runLoaders,
  serverRendered,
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

      let effectiveUrl = url;
      let effectiveRequest = request;
      if (isDataRequest) {
        effectiveUrl = new URL(url.href);
        effectiveUrl.searchParams.delete(DATA_PARAM);
        effectiveRequest = new Request(effectiveUrl.href, {
          method: request.method,
          headers: request.headers,
          signal: request.signal,
        });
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
        const target = redirectUrl(
          redirect,
          basename,
          effectiveUrl.origin,
          location
        );
        const locationHeader =
          target.origin === effectiveUrl.origin
            ? target.pathname + target.search + target.hash
            : target.href;
        const headers = new Headers(redirect.headers);
        headers.set('Location', locationHeader);
        return new Response(null, { status: redirect.status, headers });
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
        searchData,
        errors,
        statusCode: errors
          ? isRouteErrorResponse(first)
            ? first.status
            : 500
          : 200,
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
  const resets = new Set<() => void>();
  return () => drawRoute(router, 0, resets);
});

/**
 * The context's data as a JavaScript literal for a `<script>`: safe inside
 * HTML (`<`, `>`, `&`, U+2028, U+2029 escaped). Errors keep their kind; an
 * `Error`'s message is hidden in production.
 */
export const serializeHydrationData = (context: StaticHandlerContext) => {
  const errors = serializeErrors(context.errors);
  return JSON.stringify({ loaderData: context.loaderData, errors }).replace(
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
