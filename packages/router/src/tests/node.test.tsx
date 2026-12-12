// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest';
import { createServer, request as httpRequest } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { h, mount } from 'lithent';
import { renderToString } from 'lithent/ssr';
import { Outlet, redirect } from '../index';
import type { RouteObject, RouteProps } from '../index';
import { StaticRouterProvider, createStaticHandler } from '../server';
import { sendResponse, toRequest } from '../node';

let server: Server | null = null;
afterEach(async () => {
  if (server) await new Promise(done => server!.close(done));
  server = null;
});

/** A node:http server on a free port, with `handle` per request. */
const listen = async (
  handle: (req: IncomingMessage, res: ServerResponse) => unknown
) => {
  server = createServer((req, res) => {
    Promise.resolve(handle(req, res)).catch(error => {
      res.statusCode = 500;
      res.end(String(error));
    });
  });
  await new Promise<void>(done => server!.listen(0, '127.0.0.1', done));
  return `http://127.0.0.1:${(server!.address() as AddressInfo).port}`;
};

describe('toRequest', () => {
  it('carries the URL, method, every header (repeated ones too) and a body', async () => {
    let seen: Request | null = null;
    let body = '';
    const origin = await listen(async (req, res) => {
      seen = toRequest(req, res);
      body = await seen.text();
      res.end('ok');
    });
    const response = await fetch(`${origin}/pasta/carbonara?sort=new`, {
      method: 'POST',
      headers: [
        ['x-one', 'a'],
        ['x-one', 'b'],
        ['content-type', 'text/plain'],
      ],
      body: 'hello',
    });
    expect(await response.text()).toBe('ok');
    const request = seen as unknown as Request;
    expect(request.url).toBe(`${origin}/pasta/carbonara?sort=new`);
    expect(request.method).toBe('POST');
    expect(request.headers.get('x-one')).toBe('a, b');
    expect(body).toBe('hello');
  });

  it('takes the origin a proxy-aware server trusts, and Express originalUrl', async () => {
    let url = '';
    const origin = await listen((req, res) => {
      // As Express sets it inside a mounted router.
      (req as { originalUrl?: string }).originalUrl = '/app' + req.url;
      url = toRequest(req, res, { origin: 'https://example.com' }).url;
      res.end();
    });
    await fetch(`${origin}/page?x=1`);
    expect(url).toBe('https://example.com/app/page?x=1');
  });

  it('aborts its signal when the client goes away, not after a finished response', async () => {
    const signals: AbortSignal[] = [];
    let closed!: () => void;
    const gone = new Promise<void>(resolve => (closed = resolve));
    const origin = await listen((req, res) => {
      const request = toRequest(req, res);
      signals.push(request.signal);
      if (req.url === '/fast') return void res.end('done');
      request.signal.addEventListener('abort', () => closed());
    });
    await (await fetch(`${origin}/fast`)).text();
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(signals[0].aborted).toBe(false);

    const slow = httpRequest(`${origin}/slow`);
    slow.on('error', () => {});
    slow.end();
    await new Promise(resolve => setTimeout(resolve, 50));
    slow.destroy();
    await gone;
    expect(signals[1].aborted).toBe(true);
  });
});

describe('sendResponse', () => {
  it('sends the status, the headers, each Set-Cookie apart and a streamed body', async () => {
    const origin = await listen((_req, res) => {
      const headers = new Headers({ 'content-type': 'text/plain' });
      headers.append('set-cookie', 'a=1; Path=/');
      headers.append('set-cookie', 'b=2; Path=/');
      const encoder = new TextEncoder();
      const body = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode('one '));
          controller.enqueue(encoder.encode('two'));
          controller.close();
        },
      });
      return sendResponse(
        res,
        new Response(body, { status: 201, statusText: 'Made', headers })
      );
    });
    const response = await fetch(origin);
    expect([response.status, response.statusText]).toEqual([201, 'Made']);
    expect(response.headers.get('content-type')).toBe('text/plain');
    expect(response.headers.getSetCookie()).toEqual([
      'a=1; Path=/',
      'b=2; Path=/',
    ]);
    expect(await response.text()).toBe('one two');
  });
});

describe('a node:http server with the router', () => {
  const Root = mount(() => () => (
    <main>
      <Outlet />
    </main>
  ));
  const Page = mount<RouteProps<() => string>>((_r, props) => () => (
    <p>{props.loaderData}</p>
  ));
  const routes: RouteObject[] = [
    {
      path: '/',
      Component: Root,
      children: [
        { path: 'old', loader: () => redirect('/new') },
        {
          path: ':name',
          Component: Page,
          loader: ({ params, request }) =>
            `${params.name} ${new URL(request.url).search}`,
        },
      ],
    },
  ];

  it('serves pages, redirects and 404s through toRequest and sendResponse', async () => {
    const handler = createStaticHandler(routes);
    const origin = await listen(async (req, res) => {
      const context = await handler.query(toRequest(req, res));
      if (context instanceof Response) return sendResponse(res, context);
      const html = renderToString(<StaticRouterProvider context={context} />);
      return sendResponse(
        res,
        new Response(`<!doctype html>${html}`, {
          status: context.statusCode,
          headers: { 'content-type': 'text/html' },
        })
      );
    });

    const page = await fetch(`${origin}/new?x=1`);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain('<main><p>new ?x=1</p></main>');

    const moved = await fetch(`${origin}/old`, { redirect: 'manual' });
    expect(moved.status).toBe(302);
    expect(moved.headers.get('location')).toBe('/new');

    const missing = await fetch(`${origin}/a/b/c`);
    expect(missing.status).toBe(404);
  });
});
