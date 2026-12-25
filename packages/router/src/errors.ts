/**
 * Loader results with a status: `redirect()`, `data()` and the error a route's
 * `ErrorBoundary` receives for them. Names and shapes follow React Router
 * (MIT) so route modules move over unchanged (docs/router DESIGN §7).
 */

const REDIRECT_STATUSES = [301, 302, 303, 307, 308];

/** A value with a status and headers, returned or thrown by a loader. */
export class DataWithResponseInit<T = unknown> {
  // Declared, not class fields: fields would bring a defineProperty helper
  // into the bundle for the es2020 target.
  declare readonly data: T;
  declare readonly init: ResponseInit;
  constructor(data: T, init: ResponseInit = {}) {
    this.data = data;
    this.init = init;
  }
}

export const data = <T>(value: T, init?: number | ResponseInit) =>
  new DataWithResponseInit(
    value,
    typeof init === 'number' ? { status: init } : init
  );

/** A redirect response; a loader returns or throws it. */
export const redirect = (url: string, init: number | ResponseInit = 302) => {
  const responseInit = typeof init === 'number' ? { status: init } : init;
  const headers = new Headers(responseInit.headers);
  headers.set('Location', url);
  return new Response(null, {
    ...responseInit,
    status: responseInit.status || 302,
    headers,
  });
};

export const isRedirectResponse = (value: unknown): value is Response =>
  value instanceof Response &&
  REDIRECT_STATUSES.indexOf(value.status) !== -1 &&
  value.headers.has('Location');

/** The error a route gets for a thrown `data()`, a thrown response or a 404. */
export class ErrorResponse {
  declare readonly status: number;
  declare readonly statusText: string;
  declare readonly data: unknown;
  declare readonly internal: boolean;
  constructor(
    status: number,
    statusText = '',
    data?: unknown,
    internal = false
  ) {
    this.status = status;
    this.statusText = statusText;
    this.data = data;
    this.internal = internal;
  }
}

export const isRouteErrorResponse = (error: unknown): error is ErrorResponse =>
  !!error &&
  typeof error === 'object' &&
  typeof (error as ErrorResponse).status === 'number' &&
  typeof (error as ErrorResponse).statusText === 'string' &&
  typeof (error as ErrorResponse).internal === 'boolean' &&
  'data' in (error as object);

/**
 * An error the router makes itself. Its `data` is an `Error`, so that text in
 * `error.data` always comes from the app (docs/ax-dx DC-3).
 */
export const routerError = (
  status: number,
  statusText: string,
  message: string
) => new ErrorResponse(status, statusText, new Error(message), true);

export const notFound = (pathname: string) =>
  routerError(404, 'Not Found', `No route matches URL "${pathname}"`);

/** A response body as data: JSON when it says so, text otherwise. */
export const readBody = async (response: Response) => {
  const type = response.headers.get('Content-Type') as string;
  return /\bapplication\/json\b/.test(type) ? response.json() : response.text();
};
