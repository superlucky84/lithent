import { mount } from 'lithent';
import { drawRoute } from './components';
import { renderErrorHandlers, scrollScripts } from './context';
import { isRouteErrorResponse } from './errors';
import { createLocation } from './history';
import type { Location } from './history';
import { matchRoutes } from './match';
import {
  IDLE,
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

/** The result of a query: what the request matched, its data and status. */
export type StaticHandlerContext = {
  basename: string;
  location: Location;
  matches: DataRouteMatch[];
  loaderData: Record<string, unknown>;
  errors: Record<string, unknown> | null;
  /** 200, the status of the error drawn, or 500; a render error drawn sets 500. */
  statusCode: number;
};

export type StaticHandler = {
  /** A redirect comes back as a `Response`; anything else as the context to draw. */
  query(request: Request): Promise<StaticHandlerContext | Response>;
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
      const location = createLocation(
        url.pathname + url.search + url.hash,
        null,
        'default'
      );
      const matches = matchRoutes(dataRoutes, location, basename);
      if (!matches) {
        return {
          basename,
          location,
          ...notFoundState(dataRoutes, location),
          statusCode: 404,
        };
      }

      const outcomes = await runLoaders(matches, request, () => true);
      const redirect = redirectOf(outcomes);
      if (redirect) {
        const target = redirectUrl(redirect, basename, url.origin, location);
        const headers = new Headers(redirect.headers);
        headers.set(
          'Location',
          target.origin === url.origin
            ? target.pathname + target.search + target.hash
            : target.href
        );
        return new Response(null, { status: redirect.status, headers });
      }

      const { loaderData, errors } = collect(matches, outcomes, {});
      const first = errors && errors[Object.keys(errors)[0]];
      return {
        basename,
        location,
        matches,
        loaderData,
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
      errors: context.errors,
      navigation: IDLE,
      historyAction: 'POP',
      initialized: true,
      preventScrollReset: false,
    },
    basename: context.basename,
    routes: [],
    subscribe: () => () => false,
    navigate: () =>
      Promise.reject(new Error('navigate() cannot run in a server render.')),
    createHref: to => hrefFrom(context.basename, context.location, to),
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

const production = () =>
  typeof process !== 'undefined' &&
  !!process.env &&
  process.env.NODE_ENV === 'production';

/**
 * The context's data as a JavaScript literal for a `<script>`: safe inside
 * HTML (`<`, `>`, `&`, U+2028, U+2029 escaped). Errors keep their kind; an
 * `Error`'s message is hidden in production.
 */
export const serializeHydrationData = (context: StaticHandlerContext) => {
  let errors: Record<string, unknown> | null = null;
  if (context.errors) {
    errors = {};
    for (const id in context.errors) {
      const error = context.errors[id];
      errors[id] = isRouteErrorResponse(error)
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
  }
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
