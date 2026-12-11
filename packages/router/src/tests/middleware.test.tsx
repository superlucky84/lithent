import { afterEach, describe, expect, it } from 'vitest';
import { h, mount, nextTick, render } from 'lithent';
import { renderToString } from 'lithent/ssr';
import {
  Form,
  Outlet,
  RouterProvider,
  RouterContextProvider,
  createContext,
  createMemoryRouter,
  data,
  isRouteErrorResponse,
  redirect,
  useFetcher,
} from '../index';
import type {
  RouteErrorBoundaryProps,
  RouteObject,
  RouteProps,
} from '../index';
import { StaticRouterProvider, createStaticHandler } from '../server';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

const mountInto = (vnode: ReturnType<typeof h>) => {
  const host = document.createElement('div');
  document.body.appendChild(host);
  const unmount = render(vnode, host);
  cleanups.push(() => {
    unmount();
    host.remove();
  });
  return { host, unmount };
};

const flush = async (n = 8) => {
  for (let i = 0; i < n; i++) {
    await nextTick();
    await new Promise(r => setTimeout(r, 0));
  }
};

describe('createContext & RouterContextProvider (#163)', () => {
  it('supports default values, set/get overrides, and throws on missing required context', () => {
    const requiredUser = createContext<{ id: string }>();
    const optionalTheme = createContext<string>('light');
    const explicitUndefined = createContext<string | undefined>(undefined);

    const provider = new RouterContextProvider();
    expect(() => provider.get(requiredUser)).toThrow(
      'No value found for context'
    );
    expect(provider.get(optionalTheme)).toBe('light');
    expect(provider.get(explicitUndefined)).toBeUndefined();

    provider.set(requiredUser, { id: 'u1' });
    provider.set(optionalTheme, 'dark');
    expect(provider.get(requiredUser)).toEqual({ id: 'u1' });
    expect(provider.get(optionalTheme)).toBe('dark');
  });
});

describe('Server route middleware (#163)', () => {
  it('runs parent -> child in onion order, shares context with action & loader, and propagates response headers', async () => {
    const userCtx = createContext<string>();
    const roleCtx = createContext<string>('guest');
    const log: string[] = [];

    const routes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        middleware: [
          async ({ request, context }, next) => {
            log.push('root-mw-1:before');
            context.set(userCtx, request.headers.get('x-user') || 'anon');
            const res = await next();
            res.headers.set('X-Root-Trace', 'ok');
            res.headers.append('Set-Cookie', 'a=1');
            log.push('root-mw-1:after');
            return res;
          },
          // Returning void without calling next() auto-advances
          ({ context }) => {
            log.push('root-mw-2');
            if (context.get(userCtx) === 'alice') {
              context.set(roleCtx, 'admin');
            }
          },
        ],
        loader: ({ context }) => {
          log.push('root-loader');
          return { user: context.get(userCtx), role: context.get(roleCtx) };
        },
        Component: mount<RouteProps<() => { user: string; role: string }>>(
          () => p => (
            <div id="root">
              {p.loaderData.user}:{p.loaderData.role}
              <Outlet />
            </div>
          )
        ),
        children: [
          {
            id: 'secret',
            path: 'secret/:id',
            middleware: [
              async ({ params, context }, next) => {
                log.push(`child-mw:before:${params.id}`);
                const res = await next();
                res.headers.set('X-Child-User', context.get(userCtx));
                res.headers.append('Set-Cookie', 'b=2');
                log.push('child-mw:after');
                return res;
              },
            ],
            action: ({ context, params }) => {
              log.push('child-action');
              return { savedBy: context.get(userCtx), id: params.id };
            },
            loader: ({ context, params }) => {
              log.push('child-loader');
              return {
                item: params.id,
                by: context.get(userCtx),
                role: context.get(roleCtx),
              };
            },
            Component: mount<
              RouteProps<
                () => { item: string; by: string; role: string },
                unknown,
                () => { savedBy: string; id: string }
              >
            >(() => p => (
              <span id="secret">
                {p.loaderData.item}/{p.loaderData.by}/{p.loaderData.role}/
                {p.actionData?.savedBy ?? ''}
              </span>
            )),
          },
        ],
      },
    ];

    const handler = createStaticHandler(routes);

    // 1. SSR GET
    const ctx = await handler.query(
      new Request('http://localhost/secret/42', {
        headers: { 'x-user': 'alice' },
      })
    );
    if (ctx instanceof Response)
      throw new Error('expected StaticHandlerContext');
    expect(ctx.statusCode).toBe(200);
    expect(ctx.headers.get('X-Root-Trace')).toBe('ok');
    expect(ctx.headers.get('X-Child-User')).toBe('alice');
    expect(ctx.headers.getSetCookie()).toEqual(['b=2', 'a=1']);
    expect(log).toEqual([
      'root-mw-1:before',
      'root-mw-2',
      'child-mw:before:42',
      'root-loader',
      'child-loader',
      'child-mw:after',
      'root-mw-1:after',
    ]);
    const html = renderToString(<StaticRouterProvider context={ctx} />);
    expect(html).toContain('alice:admin');
    expect(html).toContain('42/alice/admin/');

    // 2. SSR POST (action + loader share the same per-request context)
    log.length = 0;
    const postCtx = await handler.query(
      new Request('http://localhost/secret/99', {
        method: 'POST',
        headers: { 'x-user': 'alice' },
      })
    );
    if (postCtx instanceof Response)
      throw new Error('expected StaticHandlerContext');
    expect(postCtx.actionData).toEqual({
      secret: { savedBy: 'alice', id: '99' },
    });
    expect(postCtx.headers.get('X-Root-Trace')).toBe('ok');
    expect(log).toEqual([
      'root-mw-1:before',
      'root-mw-2',
      'child-mw:before:99',
      'child-action',
      'root-loader',
      'child-loader',
      'child-mw:after',
      'root-mw-1:after',
    ]);

    // 3. ?_data= request propagates headers onto JSON Response
    const dataRes = await handler.query(
      new Request('http://localhost/secret/7?_data=secret', {
        headers: { 'x-user': 'bob' },
      })
    );
    if (!(dataRes instanceof Response)) throw new Error('expected Response');
    expect(dataRes.headers.get('X-Root-Trace')).toBe('ok');
    expect(dataRes.headers.get('X-Child-User')).toBe('bob');
    expect(await dataRes.json()).toEqual({
      __lithentData: true,
      loaderData: { secret: { item: '7', by: 'bob', role: 'guest' } },
      errors: null,
    });
  });

  it('short-circuits on redirect, direct Response, and thrown errors routed to ErrorBoundary', async () => {
    let childLoaderRuns = 0;

    const Err = mount<RouteErrorBoundaryProps>(() => p => (
      <div id="err">
        {isRouteErrorResponse(p.error)
          ? `${p.error.status}:${String(p.error.data)}`
          : (p.error as Error).message}
      </div>
    ));

    const routes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        ErrorBoundary: Err,
        middleware: [
          async ({ request }, next) => {
            const mode = new URL(request.url).searchParams.get('mode');
            if (mode === 'redirect') return redirect('/login');
            if (mode === 'raw') return new Response('Teapot', { status: 418 });
            if (mode === 'forbid') throw data('Forbidden', 403);
            const res = await next();
            res.headers.set('X-Outer', '1');
            return res;
          },
        ],
        loader: () => 'root-ok',
        Component: mount(() => () => <Outlet />),
        children: [
          {
            id: 'child',
            path: 'dashboard',
            loader: () => {
              childLoaderRuns += 1;
              return 'dash';
            },
            Component: mount(() => () => <span>dash</span>),
          },
        ],
      },
    ];

    const handler = createStaticHandler(routes);

    // 1. Short-circuit redirect (SSR)
    const redir = await handler.query(
      new Request('http://localhost/dashboard?mode=redirect')
    );
    if (!(redir instanceof Response)) throw new Error('expected redirect');
    expect(redir.status).toBe(302);
    expect(redir.headers.get('Location')).toBe('/login');
    expect(childLoaderRuns).toBe(0);

    // 2. Short-circuit redirect (?_data=)
    const dataRedir = await handler.query(
      new Request('http://localhost/dashboard?mode=redirect&_data=child')
    );
    if (!(dataRedir instanceof Response)) throw new Error('expected Response');
    expect(await dataRedir.json()).toEqual({
      __lithentData: true,
      redirect: { location: '/login', status: 302 },
    });
    expect(childLoaderRuns).toBe(0);

    // 3. Direct Response short-circuit
    const raw = await handler.query(
      new Request('http://localhost/dashboard?mode=raw')
    );
    if (!(raw instanceof Response)) throw new Error('expected Response');
    expect(raw.status).toBe(418);
    expect(await raw.text()).toBe('Teapot');
    expect(childLoaderRuns).toBe(0);

    // 4. Thrown data(..., 403) routed to ErrorBoundary
    const errCtx = await handler.query(
      new Request('http://localhost/dashboard?mode=forbid')
    );
    if (errCtx instanceof Response) throw new Error('expected error context');
    expect(errCtx.statusCode).toBe(403);
    expect(childLoaderRuns).toBe(0);
    const html = renderToString(<StaticRouterProvider context={errCtx} />);
    expect(html).toContain('<div id="err">403:Forbidden</div>');
  });

  it('preserves single basename on redirects through ancestor middleware and does not mask middleware errors with child validateSearch', async () => {
    const Err = mount<RouteErrorBoundaryProps>(() => p => (
      <div id="err">
        {isRouteErrorResponse(p.error)
          ? `${p.error.status}:${String(p.error.data)}`
          : (p.error as Error).message}
      </div>
    ));

    let childSearchRuns = 0;
    const routes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        ErrorBoundary: Err,
        middleware: [
          async ({ request }, next) => {
            if (new URL(request.url).searchParams.get('deny') === '1') {
              throw data('Forbidden', 403);
            }
            const res = await next();
            res.headers.set('X-Trace', 'outer');
            return res;
          },
        ],
        Component: mount(() => () => <Outlet />),
        children: [
          {
            id: 'secret',
            path: 'secret',
            middleware: [
              async (_args, next) => {
                const res = await next();
                res.headers.set('X-Inner', '1');
                return res;
              },
            ],
            validateSearch: raw => {
              childSearchRuns += 1;
              if (!raw.q) throw new Error('q required');
              return { q: String(raw.q) };
            },
            loader: () => redirect('/login'),
            Component: mount(() => () => <span>secret</span>),
          },
        ],
      },
    ];

    const handler = createStaticHandler(routes, { basename: '/app' });

    // C-3: redirect from child loader passes through two ancestor middlewares without duplicating /app
    const redir = await handler.query(
      new Request('http://localhost/app/secret?q=ok')
    );
    if (!(redir instanceof Response)) throw new Error('expected redirect');
    expect(redir.status).toBe(302);
    expect(redir.headers.get('Location')).toBe('/app/login');
    expect(redir.headers.get('X-Inner')).toBe('1');
    expect(redir.headers.get('X-Trace')).toBe('outer');

    // W-3: parent middleware 403 is not masked by child validateSearch throwing
    childSearchRuns = 0;
    const denied = await handler.query(
      new Request('http://localhost/app/secret?deny=1')
    );
    if (denied instanceof Response) throw new Error('expected error context');
    expect(childSearchRuns).toBe(0);
    expect(denied.statusCode).toBe(403);
    const html = renderToString(<StaticRouterProvider context={denied} />);
    expect(html).toContain('<div id="err">403:Forbidden</div>');
  });
});

describe('Client route clientMiddleware (#163)', () => {
  it('runs parent -> child on navigation, Form action, and fetcher, with context sharing and redirect/error short-circuit', async () => {
    const traceCtx = createContext<string[]>([]);
    let authed = false;
    let fetcherRef!: ReturnType<typeof useFetcher<string>>;
    const events: string[] = [];

    const Err = mount<RouteErrorBoundaryProps>(() => p => (
      <div id="err">{(p.error as Error).message}</div>
    ));

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          ErrorBoundary: Err,
          clientMiddleware: [
            async ({ context }, next) => {
              const list = ['root'];
              context.set(traceCtx, list);
              events.push('root:before');
              await next();
              events.push('root:after');
            },
          ],
          Component: mount(() => () => (
            <div>
              <Outlet />
            </div>
          )),
          children: [
            {
              id: 'login',
              path: 'login',
              Component: mount(() => () => <div id="login">LOGIN</div>),
            },
            {
              id: 'app',
              path: 'app',
              clientMiddleware: [
                ({ request, context }) => {
                  const url = new URL(request.url);
                  if (url.searchParams.get('fail') === '1') {
                    throw new Error('client-mw-denied');
                  }
                  if (!authed) return redirect('/login');
                  context.get(traceCtx).push('app');
                  return;
                },
              ],
              loader: ({ context }) => ({
                trace: [...context.get(traceCtx), 'loader'].join('>'),
              }),
              action: ({ context }) => {
                context.get(traceCtx).push('action');
                return { trace: context.get(traceCtx).join('>') };
              },
              Component: mount<
                RouteProps<
                  () => { trace: string },
                  unknown,
                  () => { trace: string }
                >
              >(() => {
                fetcherRef = useFetcher<string>();
                return p => (
                  <div>
                    <span id="loader-trace">{p.loaderData.trace}</span>
                    <span id="action-trace">{p.actionData?.trace ?? ''}</span>
                    <span id="fetcher-data">{fetcherRef.data ?? ''}</span>
                    <Form method="post" id="f">
                      <button type="submit">Go</button>
                    </Form>
                  </div>
                );
              }),
            },
            {
              id: 'ping',
              path: 'ping',
              loader: ({ context }) =>
                [...context.get(traceCtx), 'ping'].join('>'),
            },
          ],
        },
      ],
      { initialEntries: ['/app'] }
    );
    cleanups.push(() => router.dispose());
    await router.ready();

    const { host } = mountInto(<RouterProvider router={router} />);
    await flush();

    // 1. Initial unauthenticated load redirected by clientMiddleware to /login
    expect(router.state.location.pathname).toBe('/login');
    expect(host.querySelector('#login')!.textContent).toBe('LOGIN');

    // 2. Authenticated navigation runs parent -> child clientMiddleware and shares context
    authed = true;
    events.length = 0;
    await router.navigate('/app');
    await flush();
    expect(host.querySelector('#loader-trace')!.textContent).toBe(
      'root>app>loader'
    );
    expect(events).toEqual(['root:before', 'root:after']);

    // 3. <Form method="post"> runs clientMiddleware before action and shares context
    const form = host.querySelector('#f') as HTMLFormElement;
    form.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    await flush();
    expect(host.querySelector('#action-trace')!.textContent).toBe(
      'root>app>action'
    );

    // 4. fetcher.load also runs clientMiddleware and shares context
    await fetcherRef.load('/ping');
    await flush();
    expect(host.querySelector('#fetcher-data')!.textContent).toBe('root>ping');

    // 5. clientMiddleware throw routes to ErrorBoundary
    await router.navigate('/app?fail=1');
    await flush();
    expect(host.querySelector('#err')!.textContent).toBe('client-mw-denied');
  });
});
