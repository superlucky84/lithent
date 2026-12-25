import { componentMap } from 'lithent';
import type { CompKey } from 'lithent';
import { DataWithResponseInit, isRouteErrorResponse } from './errors';
import { joinPaths, normalizePathname } from './path';
import type { DataRouteMatch, Outcome } from './router';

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

/** A submission no matched route has an action for: why, and what to do. */
export const reportNoAction = (
  request: string,
  search: string,
  matches: DataRouteMatch[]
) => {
  const last = matches.length - 1;
  const names = matches.map((_match, i) => routeName(matches, i));
  const why = !new URLSearchParams(search).getAll('index').includes('')
    ? `It matches ${names.join(', ')}, and none of them exports an action.`
    : matches[last].route.index
      ? `"?index" asks for the index route, and ${names[last]} exports no action.`
      : `"?index" asks for the index route, and ${names[last]} is not one.`;
  console.error(
    `${PREFIX} 405 Method Not Allowed: no route action handles ${request}.\n${why}\nExport \`action\` or \`clientAction\` from the route that should handle it, or give the form the \`action\` URL of a route that has one.`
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

/** `where` is left out for an error of the server: only the server knows the route. */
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

/** What failed in a navigation, from what its routes came back with. */
export const reportNavigation = (
  request: string,
  matches: DataRouteMatch[],
  outcomes: Outcome[],
  kindOf: (index: number, error: unknown) => string | undefined
) => {
  outcomes.forEach((outcome, i) => {
    if (!('error' in outcome)) return;
    const kind = kindOf(i, outcome.error);
    if (!kind) return;
    reportFailure(
      request,
      `The ${kind} of ${routeName(matches, i)} failed.`,
      outcome.error
    );
  });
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
