import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, mount } from 'lithent';
import { render, cleanup } from 'lithent/test';
import {
  Form,
  Link,
  RouterProvider,
  createMemoryRouter,
  data,
  redirect,
} from '../index';
import { createStaticHandler } from '../server';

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
