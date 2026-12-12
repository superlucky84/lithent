import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, mount } from 'lithent';
import { render, cleanup } from 'lithent/test';
import { renderToString } from 'lithent/ssr';
import {
  Form,
  Link,
  RouterProvider,
  createMemoryRouter,
  data,
  redirect,
} from '../index';
import { createStaticHandler, StaticRouterProvider } from '../server';

const req = (path: string, method = 'GET') =>
  new Request('http://localhost' + path, { method });
afterEach(cleanup);

describe('resource routes and document headers (#169)', () => {
  it('returns a lazy leaf stream without consuming it or calling page loaders', async () => {
    const parent = vi.fn(() => 'parent');
    const response = new Response(new Uint8Array([0, 255, 1]), {
      status: 206,
      headers: { 'Content-Type': 'application/octet-stream' },
    });
    const handler = createStaticHandler(
      [
        {
          path: '/',
          loader: parent,
          middleware: [
            async (_, next) => {
              const res = await next();
              res.headers.set('X-Trace', 'ok');
              return res;
            },
          ],
          children: [
            {
              path: 'download/:id',
              lazy: async () => ({
                loader: ({ params }) =>
                  params.id === '1' ? response : redirect('/login'),
                action: ({ request }) =>
                  new Response(request.method, { status: 201 }),
              }),
            },
          ],
        },
      ],
      { basename: '/app' }
    );
    const res = await handler.query(req('/app/download/1'));
    expect(res).toBe(response);
    expect(response.bodyUsed).toBe(false);
    expect(response.headers.get('X-Trace')).toBe('ok');
    expect([...new Uint8Array(await response.arrayBuffer())]).toEqual([
      0, 255, 1,
    ]);
    const post = await handler.query(req('/app/download/1', 'POST'));
    expect(post).toBeInstanceOf(Response);
    expect((post as Response).status).toBe(201);
    expect(await (post as Response).text()).toBe('POST');
    const moved = await handler.query(req('/app/download/2'));
    expect(moved.headers.get('location')).toBe('/app/login');
    expect(parent).not.toHaveBeenCalled();
  });

  it('prioritizes a parent failure over a page Response and releases the unused body', async () => {
    const cancel = vi.fn();
    const handler = createStaticHandler([
      {
        id: 'top',
        path: '/',
        loader: () => {
          throw data('busy', 503);
        },
        children: [
          {
            id: 'page',
            path: 'page',
            Component: () => null,
            loader: () => new Response(new ReadableStream({ cancel })),
          },
        ],
      },
    ]);
    const result = await handler.query(req('/page'));
    if (result instanceof Response) throw new Error('Expected a boundary');
    expect(result.statusCode).toBe(503);
    expect(result.loaderData).not.toHaveProperty('page');
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('keeps action status and cookies when a revalidation loader returns JSON', async () => {
    const handler = createStaticHandler([
      {
        id: 'page',
        path: '/',
        Component: () => null,
        action: () =>
          data('done', { status: 202, headers: { 'Set-Cookie': 'saved=yes' } }),
        loader: ({ request }) => Response.json({ method: request.method }),
      },
    ]);
    const result = await handler.query(req('/', 'POST'));
    if (result instanceof Response) throw new Error('Expected a document');
    expect(result.statusCode).toBe(202);
    expect(result.actionData).toEqual({ page: 'done' });
    expect(result.loaderData).toEqual({ page: { method: 'GET' } });
    expect(result.headers.getSetCookie()).toEqual(['saved=yes']);
    expect(result.headers.has('content-type')).toBe(false);
  });

  it('preserves individual action cookies below the rendering error boundary', async () => {
    const handler = createStaticHandler([
      {
        path: '/',
        headers: () => ({ 'X-Boundary': 'ok' }),
        children: [
          {
            path: 'save',
            action: () =>
              data('done', {
                headers: [
                  ['Set-Cookie', 'a=1'],
                  ['Set-Cookie', 'b=2'],
                  ['ETag', 'stale'],
                ],
              }),
            loader: () => {
              throw data('oops', 503);
            },
          },
        ],
      },
    ]);
    const result = await handler.query(req('/save', 'POST'));
    expect(result.headers.getSetCookie()).toEqual(['a=1', 'b=2']);
    expect(result.headers.get('X-Boundary')).toBe('ok');
    expect(result.headers.has('etag')).toBe(false);
  });

  it('discards success metadata after next fails but keeps committed cookies', async () => {
    const handler = createStaticHandler([
      {
        path: '/',
        middleware: [
          async (_, next) => {
            await next();
            throw data('busy', {
              status: 503,
              headers: { 'Retry-After': '10' },
            });
          },
        ],
        loader: () =>
          data('ok', { headers: { 'Cache-Control': 'public', ETag: 'stale' } }),
        action: () =>
          data('done', {
            headers: { 'Set-Cookie': 'done=yes', 'X-Action': 'stale' },
          }),
      },
    ]);
    const result = await handler.query(req('/', 'POST'));
    if (result instanceof Response) throw new Error('Expected a boundary');
    expect(result.statusCode).toBe(503);
    expect(result.headers.get('retry-after')).toBe('10');
    expect(result.headers.getSetCookie()).toEqual(['done=yes']);
    for (const name of ['cache-control', 'etag', 'x-action'])
      expect(result.headers.has(name)).toBe(false);
  });

  it('keeps committed cookies when a boundary reruns a redirecting parent', async () => {
    const parent = vi
      .fn()
      .mockReturnValueOnce('ok')
      .mockReturnValue(
        redirect('/login', { headers: { 'Set-Cookie': 'login=1' } })
      );
    const handler = createStaticHandler(
      [
        {
          path: '/',
          loader: parent,
          children: [
            {
              path: 'save',
              ErrorBoundary: () => null,
              action: () =>
                data('saved', {
                  headers: [
                    ['Set-Cookie', 'a=1'],
                    ['Set-Cookie', 'b=2'],
                    ['ETag', 'stale'],
                  ],
                }),
              middleware: [
                async (_, next) => {
                  await next();
                  throw new Error('after action');
                },
              ],
            },
          ],
        },
      ],
      { basename: '/app' }
    );
    const result = await handler.query(req('/app/save', 'POST'));
    expect(parent).toHaveBeenCalledTimes(2);
    expect(result.headers.get('Location')).toBe('/app/login');
    expect(result.headers.getSetCookie()).toEqual(['login=1', 'a=1', 'b=2']);
    expect(result.headers.has('ETag')).toBe(false);
  });

  it.each(['return', 'throw'])(
    'releases the resource when middleware redirects via %s',
    async mode => {
      const cancel = vi.fn();
      const handler = createStaticHandler([
        {
          path: '/',
          loader: () => new Response(new ReadableStream({ cancel })),
          middleware: [
            async (_, next) => {
              await next();
              if (mode === 'throw') throw redirect('/login');
              return redirect('/login');
            },
          ],
        },
      ]);
      const result = await handler.query(req('/'));
      expect(result.headers.get('Location')).toBe('/login');
      expect(cancel).toHaveBeenCalledOnce();
    }
  );

  it('lets middleware edit fetched response headers without reading the stream', async () => {
    const upstream = await fetch('data:text/plain,report');
    const handler = createStaticHandler([
      {
        path: '/',
        loader: () => upstream,
        middleware: [
          async (_, next) => {
            const res = await next();
            res.headers.set('X-Trace', 'ok');
            return res;
          },
        ],
      },
    ]);
    const result = await handler.query(req('/'));
    if (!(result instanceof Response)) throw new Error('Expected resource');
    expect(result.headers.get('X-Trace')).toBe('ok');
    expect(upstream.bodyUsed).toBe(false);
    expect(await result.text()).toBe('report');
  });

  it('applies root headers on cold 404s and failed lazy descendants', async () => {
    const loader = vi.fn();
    const handler = createStaticHandler([
      {
        path: '/',
        lazy: async () => ({ loader, headers: () => ({ 'X-App': 'root' }) }),
        children: [
          {
            path: 'bad',
            lazy: async () => {
              throw new Error('failed');
            },
          },
        ],
      },
    ]);
    for (const [path, status] of [
      ['/missing', 404],
      ['/bad', 500],
    ] as const) {
      const result = await handler.query(req(path));
      if (result instanceof Response) throw new Error('Expected boundary');
      expect(result.statusCode).toBe(status);
      expect(result.headers.get('x-app')).toBe('root');
    }
    expect(loader).not.toHaveBeenCalled();
  });

  it('does not silently submit a native DELETE form as POST', async () => {
    const Page = mount(() => () => (
      // @ts-expect-error native HTML forms cannot send DELETE
      <Form reloadDocument method="delete" />
    ));
    const ErrorBoundary = mount<{ error: Error }>(() => ({ error }) => (
      <p>{error.message}</p>
    ));
    const context = await createStaticHandler([
      { path: '/', Component: Page, ErrorBoundary },
    ]).query(req('/'));
    if (context instanceof Response) throw new Error('Expected document');
    const page = renderToString(<StaticRouterProvider context={context} />);
    expect(page).toContain('reloadDocument');
    expect(page).not.toContain('<form');
    expect(context.statusCode).toBe(500);
  });

  it('passes explicit page Responses through but retains the data protocol', async () => {
    const handler = createStaticHandler([
      {
        path: '/',
        id: 'root',
        Component: () => null,
        loader: () => Response.json({ ok: true }),
      },
    ]);
    const doc = await handler.query(req('/'));
    expect(await (doc as Response).json()).toEqual({ ok: true });
    const batch = await handler.query(req('/?_data=root'));
    expect(await (batch as Response).json()).toMatchObject({
      __lithentData: true,
      loaderData: { root: { ok: true } },
    });
  });

  it('combines loader, action and ancestor headers before middleware', async () => {
    const handler = createStaticHandler([
      {
        path: '/',
        id: 'root',
        middleware: [
          async (_, next) => {
            const res = await next();
            res.headers.set('X-Outer', 'ok');
            return res;
          },
        ],
        loader: () =>
          data('root', { headers: { Vary: 'Accept', 'Set-Cookie': 'a=1' } }),
        headers: ({ loaderHeaders }) => loaderHeaders,
        children: [
          {
            path: 'edit',
            id: 'edit',
            loader: () =>
              data('child', { headers: { ETag: 'abc', 'Set-Cookie': 'b=2' } }),
            action: () =>
              data('saved', {
                status: 201,
                headers: { 'X-Action': 'done', 'Set-Cookie': 'c=3' },
              }),
            headers: ({ parentHeaders, loaderHeaders, actionHeaders }) => ({
              'X-All': [
                parentHeaders.get('vary'),
                loaderHeaders.get('etag'),
                actionHeaders.get('x-action'),
              ].join('/'),
            }),
          },
        ],
      },
    ]);
    const res = await handler.query(req('/edit', 'POST'));
    if (res instanceof Response) throw new Error('Expected a document');
    expect(res.statusCode).toBe(201);
    expect(res.loaderData).toEqual({ root: 'root', edit: 'child' });
    expect(res.headers.get('x-all')).toBe('Accept/abc/done');
    expect(res.headers.get('x-outer')).toBe('ok');
    expect(res.headers.getSetCookie()).toEqual(['a=1', 'b=2', 'c=3']);
  });

  it('overrides only matching header names by default, keeping requests isolated', async () => {
    const handler = createStaticHandler([
      {
        path: '/',
        loader: () =>
          data('root', {
            headers: { Vary: 'Origin', 'Cache-Control': 'public' },
          }),
        children: [
          {
            path: ':id',
            loader: ({ params }) =>
              data('leaf', {
                headers: {
                  'Cache-Control': 'private',
                  ETag: params.id!,
                  'Content-Length': '5',
                },
              }),
          },
        ],
      },
    ]);
    const responses = await Promise.all(
      ['a', 'b'].map(id => handler.query(req('/' + id)))
    );
    expect(responses.map(r => r.headers.get('etag'))).toEqual(['a', 'b']);
    expect(responses[0].headers.get('vary')).toBe('Origin');
    expect(responses[0].headers.get('cache-control')).toBe('private');
    expect(responses[0].headers.has('content-length')).toBe(false);
  });

  it('uses the same failing match as the boundary, even if the child fails later', async () => {
    const hidden = vi.fn(() => ({}));
    const handler = createStaticHandler([
      {
        path: '/',
        Component: () => null,
        headers: ({ errorHeaders }) => ({
          'X-Error': errorHeaders.get('X-Error')!,
        }),
        loader: () => {
          throw data('parent', {
            status: 403,
            headers: { 'X-Error': 'parent' },
          });
        },
        children: [
          {
            path: 'child',
            Component: () => null,
            headers: hidden,
            loader: async () => {
              await Promise.resolve();
              throw data('leaf', {
                status: 404,
                headers: { 'X-Error': 'child' },
              });
            },
          },
        ],
      },
    ]);
    const res = await handler.query(req('/child'));
    if (res instanceof Response) throw new Error('Expected boundary');
    expect(res.statusCode).toBe(403);
    expect(res.headers.get('X-Error')).toBe('parent');
    expect(hidden).not.toHaveBeenCalled();
  });

  it('provides thrown action headers to the rendering error boundary', async () => {
    const handler = createStaticHandler([
      {
        path: '/',
        headers: ({ errorHeaders }) => errorHeaders,
        children: [
          {
            path: 'child',
            action: () => {
              throw new Response('later', {
                status: 429,
                headers: { 'Retry-After': '20' },
              });
            },
          },
        ],
      },
    ]);
    const res = await handler.query(req('/child', 'POST'));
    if (res instanceof Response) throw new Error('Expected boundary');
    expect(res.statusCode).toBe(429);
    expect(res.headers.get('Retry-After')).toBe('20');
  });

  it('lets the browser handle reloadDocument links and forms', () => {
    const click = vi.fn(),
      submit = vi.fn();
    const Page = mount(() => () => (
      <div>
        <Link to="/download" reloadDocument onClick={click}>
          File
        </Link>
        <Form
          method="post"
          action="/download"
          reloadDocument
          onSubmit={submit}
        />
      </div>
    ));
    const router = createMemoryRouter([{ path: '/', Component: Page }], {
      defaultPreload: 'render',
    });
    const preload = vi.spyOn(router, 'preloadRoute');
    const { container, unmount } = render(<RouterProvider router={router} />);
    try {
      const link = container.querySelector('a')!;
      const form = container.querySelector('form')!;
      expect(link.getAttribute('href')).toBe('/download');
      expect(form.getAttribute('action')).toBe('/download');
      expect(container.innerHTML.toLowerCase()).not.toContain('reloaddocument');
      expect(
        link.dispatchEvent(
          new Event('click', { bubbles: true, cancelable: true })
        )
      ).toBe(true);
      expect(
        form.dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true })
        )
      ).toBe(true);
      expect(click).toHaveBeenCalledOnce();
      expect(submit).toHaveBeenCalledOnce();
      expect(preload).not.toHaveBeenCalled();
    } finally {
      unmount();
      router.dispose();
    }
  });
});
