import { once } from 'node:events';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { Readable } from 'node:stream';

// `@lithent/router/node` (docs/router DESIGN §9.3, DC-16): the router's
// server side speaks the web's Request and Response. Servers built on
// Node's http module (Express, Fastify through `request.raw`, Koa through
// `ctx.req`, node:http itself) hand it their Node request with `toRequest`
// and send its Response back with `sendResponse`. Servers that already
// speak Request and Response (Hono, Bun, Deno, Workers) need neither.

export type ToRequestOptions = {
  /**
   * `protocol://host` of the request. By default it is read from the socket
   * and the Host header; behind a proxy, pass what the server trusts (in
   * Express: `` `${req.protocol}://${req.get('host')}` `` with `trust proxy`).
   */
  origin?: string;
};

/**
 * The Request for a Node request. With `res`, its signal aborts when the
 * client goes away before the response is sent, so loaders can stop.
 */
export const toRequest = (
  req: IncomingMessage,
  res?: ServerResponse,
  { origin }: ToRequestOptions = {}
): Request => {
  const base =
    origin ||
    `${(req.socket as { encrypted?: boolean }).encrypted ? 'https' : 'http'}://${req.headers.host || 'localhost'}`;
  // Express rewrites `url` inside mounted routers; `originalUrl` keeps it.
  const path = (req as { originalUrl?: string }).originalUrl || req.url || '/';

  const headers = new Headers();
  for (let i = 0; i < req.rawHeaders.length; i += 2) {
    const name = req.rawHeaders[i];
    // HTTP/2 pseudo-headers (`:path`, …) are not request headers.
    if (name.charAt(0) !== ':') headers.append(name, req.rawHeaders[i + 1]);
  }

  const controller = new AbortController();
  if (res) {
    res.once('close', () => {
      if (!res.writableFinished) controller.abort();
    });
  }

  const method = req.method || 'GET';
  const hasBody = method !== 'GET' && method !== 'HEAD';
  return new Request(new URL(path, base), {
    method,
    headers,
    signal: controller.signal,
    ...(hasBody && {
      body: Readable.toWeb(req) as ReadableStream,
      duplex: 'half',
    }),
  } as RequestInit);
};

/**
 * Sends a Response (a redirect from `query`, or a page you made with
 * `new Response(html, { status, headers })`) through a Node response:
 * status, every header (each Set-Cookie kept apart) and the body, streamed.
 */
export const sendResponse = async (
  res: ServerResponse,
  response: Response
): Promise<void> => {
  res.statusCode = response.status;
  if (response.statusText) res.statusMessage = response.statusText;
  response.headers.forEach((value, name) => {
    if (name !== 'set-cookie') res.setHeader(name, value);
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) res.setHeader('set-cookie', cookies);

  if (!response.body) {
    res.end();
    return;
  }
  const reader = response.body.getReader();
  // The client left: stop reading the body.
  const stop = () => reader.cancel().catch(() => {});
  res.once('close', stop);
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!res.write(value)) await once(res, 'drain');
    }
    res.end();
  } finally {
    res.off('close', stop);
  }
};
