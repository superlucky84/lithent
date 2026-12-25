import { componentMap } from 'lithent';
import type { CompKey } from 'lithent';
import { renderErrorHandlers } from './context';
import { DataWithResponseInit, isRouteErrorResponse } from './errors';
import { joinPaths, normalizePathname } from './path';
import { pathOf, routerInternals } from './router';
import type { DataRouteMatch, Outcome, Router } from './router';

/**
 * What the console says when a route fails or a hook is misused (docs/ax-dx
 * DC-3, DC-8). The server handler uses it as it is. In the browser every call
 * stands behind an inline `NODE_ENV` check: a production build drops the call
 * and, with it, this module.
 */

const PREFIX = '[lithent/router]';

/** What the app sent on purpose: `data()`, a `Response`, or the 404 and 405 of the router. */
export const isAnswer = (error: unknown) =>
  error instanceof Response ||
  error instanceof DataWithResponseInit ||
  isRouteErrorResponse(error);

/**
 * `src/routes/tasks.$id.tsx (/tasks/:id)`. The dev server of the Vite plugin
 * writes the file; without it the route's id stands in its place. A layout
 * without a path has no URL of its own.
 */
export const routeName = (matches: DataRouteMatch[], index: number) => {
  const { route } = matches[index];
  const { file } = route as { file?: string };
  const url = matches
    .slice(0, index + 1)
    .reduce(
      (parent, { route: { path = '' } }) =>
        path.charAt(0) === '/' ? path : joinPaths([parent, path]),
      '/'
    );
  return (
    (file || `route "${route.id}"`) +
    (route.path || route.index ? ` (${normalizePathname(url)})` : '')
  );
};

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

export const logFailure = (what: string, error: unknown) =>
  console.error(`${PREFIX} ${what}\n`, error);

/** A request no matched route has a handler for: why, and what to do. */
export const reportNoHandler = (
  kind: 'action' | 'loader',
  request: string,
  search: string,
  matches: DataRouteMatch[]
) => {
  const last = matches.length - 1;
  const [status, an, client, fix] =
    kind === 'action'
      ? [
          '405 Method Not Allowed',
          'an action',
          'clientAction',
          'give the form the `action` URL of a route that has one',
        ]
      : [
          '400 Bad Request',
          'a loader',
          'clientLoader',
          'load the URL of a route that has one',
        ];
  const names = matches.map((_match, i) => routeName(matches, i));
  const why = !new URLSearchParams(search).getAll('index').includes('')
    ? `It matches ${names.join(', ')}, and none of them exports ${an}.`
    : matches[last].route.index
      ? `"?index" asks for the index route, and ${names[last]} exports no ${kind}.`
      : `"?index" asks for the index route, and ${names[last]} is not one.`;
  console.error(
    `${PREFIX} ${status}: no route ${kind} handles ${request}.\n${why}\nExport \`${kind}\` or \`${client}\` from the route that should handle it, or ${fix}.`
  );
};

/** Errors that came from the server: their stack is in its console. */
const fromServer = /*#__PURE__*/ new WeakSet<object>();
const told = /*#__PURE__*/ new WeakSet<object>();

export const markServerErrors = (errors: Record<string, unknown>) => {
  for (const id in errors) {
    if (errors[id] instanceof Error) fromServer.add(errors[id] as Error);
  }
};

/**
 * `what` failed, with the error and its stack. For an error of the server only
 * `request`: which route failed there, the server alone knows.
 */
export const reportFailure = (
  request: string,
  what: string,
  error: unknown
) => {
  if (isAnswer(error)) return;
  if (error instanceof Error && fromServer.has(error)) {
    // One failure can reach several loaders of the page.
    if (told.has(error)) return;
    told.add(error);
    console.error(
      `${PREFIX} ${request} failed on the server: ${messageOf(error)}`
    );
  } else {
    logFailure(what, error);
  }
};

/** An answer to a data request that the router's server handler did not make. */
export const reportForeign = (
  { url, status, statusText }: Response,
  text: string
) =>
  console.error(
    `${PREFIX} The answer to ${url || 'a data request'} (${`${status} ${statusText}`.trim()}) is not from the router. The server has to send what \`createStaticHandler(routes).query(request)\` returns when that is a \`Response\`; a proxy or another handler answered here:\n${text.slice(0, 300)}`
  );

/** What a navigation found out, by the index of the match. */
export type NavigationReport = {
  path: string;
  matches: DataRouteMatch[];
  middleware: object;
  outcomes: Outcome[];
  lazyOutcomes: Outcome[] | null;
  searchErrors: Map<number, unknown>;
  /** The routes whose loader ran. */
  ran: boolean[];
  /** The errors on the screen: a route whose loader did not run keeps its own. */
  shown: Record<string, unknown> | null;
  /** It has been redirected as often as it may be. */
  stopped: boolean;
};

export const reportNavigation = ({
  path,
  matches,
  middleware,
  outcomes,
  lazyOutcomes,
  searchErrors,
  ran,
  shown,
  stopped,
}: NavigationReport) => {
  const report = (kind: string, index: number, error: unknown) =>
    reportFailure(
      `GET ${path}`,
      `The ${kind} of ${routeName(matches, index)} failed on ${path}.`,
      error
    );
  if ('error' in middleware) {
    const { error, index } = middleware as { error: unknown; index: number };
    report('clientMiddleware', index, error);
  }
  const redirected = [middleware, ...outcomes].find(o => 'redirect' in o);
  if (redirected && stopped) {
    const { redirect } = redirected as { redirect: Response };
    console.error(
      `${PREFIX} Too many redirects. The last was from ${path} to ${redirect.headers.get('Location')}.`
    );
  }
  // As on the server: a loader that failed beside one that redirected drew
  // nothing.
  if (outcomes.some(outcome => 'redirect' in outcome)) return;
  outcomes.forEach((outcome, i) => {
    if (!('error' in outcome)) return;
    const { error } = outcome;
    const { clientLoader } = matches[i].route;
    if (lazyOutcomes && lazyOutcomes[i] === outcome) {
      report('module', i, error);
    } else if (searchErrors.has(i)) {
      report('validateSearch', i, error);
    } else if (ran[i]) {
      report(clientLoader ? 'clientLoader' : 'loader', i, error);
    } else if (!shown || !Object.values(shown).includes(error)) {
      report('shouldRevalidate', i, error);
    }
  });
};

const reporters = /*#__PURE__*/ new WeakSet<object>();

/**
 * Render errors, which reach only the error views. Asked on every draw, so
 * that a handler set later, such as the recorder's, is kept and wrapped too.
 * The static router has its own report.
 */
export const reportRenderErrors = (router: Router) => {
  const next = renderErrorHandlers.get(router);
  if (!routerInternals.has(router) || (next && reporters.has(next))) return;
  const report = (error: unknown) => {
    logFailure(
      `A component failed while ${pathOf(router.state.location)} was drawn.`,
      error
    );
    if (next) next(error);
  };
  reporters.add(report);
  renderErrorHandlers.set(router, report);
};

/**
 * A hook whose result only follows the component when it is called in setup,
 * called again after the component was drawn. Setup starts a new entry, hot
 * updates included, so a drawn one means that this call is not from setup.
 */
export const reportLateHook = (
  hook: string,
  key: CompKey | null,
  result: string
) => {
  const entry = key ? componentMap.get(key) : undefined;
  if (!entry || !entry.vd.value) return;
  const once: object = entry.ctor || entry;
  if (told.has(once)) return;
  told.add(once);
  console.warn(
    `${PREFIX} ${hook}() was called after its component was drawn, so ${result}. Call it once in the setup function, before the function that draws:\n  mount(() => { const result = ${hook}(…); return () => …; })\n`,
    new Error('Called here')
  );
};
