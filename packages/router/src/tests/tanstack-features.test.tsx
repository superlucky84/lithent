import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, mount, nextTick, render } from 'lithent';
import { renderToString } from 'lithent/ssr';
import {
  Link,
  NavLink,
  Outlet,
  RouterProvider,
  createMemoryRouter,
  createRouterHooks,
  redirect,
  useRouteSearch,
} from '../index';
import type {
  RouteErrorBoundaryProps,
  RouteObject,
  RouteProps,
  StandardSchema,
} from '../index';
import { StaticRouterProvider, createStaticHandler } from '../server';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
  vi.restoreAllMocks();
});

const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};

describe('search params schema (validateSearch, DC-32, #152)', () => {
  it('validates with a plain function, passes search to loader, props, useRouteSearch, and SSR', async () => {
    const validateSearch = (raw: Record<string, unknown>) => ({
      page: Number(raw.page) || 1,
      tags: Array.isArray(raw.tag)
        ? raw.tag.map(String)
        : raw.tag
          ? [String(raw.tag)]
          : [],
    });

    const listLoader = ({ search }: { search?: unknown }) => {
      const s = search as ReturnType<typeof validateSearch>;
      return `page=${s.page};tags=${s.tags.join(',')}`;
    };

    const Sidebar = mount(() => {
      const s = useRouteSearch<ReturnType<typeof validateSearch>>('list');
      return () => (
        <aside class="side">{s.value ? s.value.page : 'none'}</aside>
      );
    });

    const routes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        Component: mount(() => () => (
          <div>
            <Sidebar />
            <Outlet />
          </div>
        )),
        children: [
          {
            id: 'list',
            path: 'items',
            validateSearch,
            loader: listLoader,
            Component: mount<
              RouteProps<typeof listLoader, typeof validateSearch>
            >(() => props => (
              <p class="list">
                {props.loaderData}|prop:{props.search.page}:
                {props.search.tags.join('+')}
              </p>
            )),
          },
        ],
      },
    ];

    // SSR
    const handler = createStaticHandler(routes);
    const ctx = await handler.query(
      new Request('http://ex.test/items?page=3&tag=js&tag=ts')
    );
    if (ctx instanceof Response) throw new Error('unexpected redirect');
    expect(ctx.searchData.list).toEqual({ page: 3, tags: ['js', 'ts'] });
    const html = renderToString(<StaticRouterProvider context={ctx} />);
    expect(html).toContain('page=3;tags=js,ts|prop:3:js+ts');
    expect(html).toContain('<aside class="side">3</aside>');

    // Browser + bound hook
    const router = createMemoryRouter(routes, {
      initialEntries: ['/items?page=2&tag=one'],
    });
    await router.ready();
    const { useRouteSearch: useBoundSearch } = createRouterHooks(router);
    const BoundReader = mount(() => {
      const s = useBoundSearch<ReturnType<typeof validateSearch>>('list');
      return () => <span class="bound">{s.value.page}</span>;
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const unmount = render(
      <div>
        <RouterProvider router={router} />
        <BoundReader />
      </div>,
      host
    );
    cleanups.push(() => {
      unmount();
      host.remove();
      router.dispose();
    });
    await settle();

    expect(host.querySelector('.list')!.textContent).toBe(
      'page=2;tags=one|prop:2:one'
    );
    expect(host.querySelector('.side')!.textContent).toBe('2');
    expect(host.querySelector('.bound')!.textContent).toBe('2');

    await router.navigate('/items?page=5&tag=a&tag=b');
    await settle();
    expect(host.querySelector('.list')!.textContent).toBe(
      'page=5;tags=a,b|prop:5:a+b'
    );
    expect(host.querySelector('.side')!.textContent).toBe('5');
    expect(host.querySelector('.bound')!.textContent).toBe('5');
  });

  it('supports Standard Schema v1 validators and routes validation errors to ErrorBoundary without running loader', async () => {
    const loaderSpy = vi.fn(() => 'loaded');
    const schema: StandardSchema<{ sort: 'asc' | 'desc' }> = {
      '~standard': {
        validate(input) {
          const raw = input as Record<string, unknown>;
          if (raw.sort === 'asc' || raw.sort === 'desc') {
            return { value: { sort: raw.sort } };
          }
          return { issues: [{ message: 'sort must be asc or desc' }] };
        },
      },
    };

    const ErrorBoundary = mount<RouteErrorBoundaryProps>(() => ({ error }) => (
      <em class="err">{(error as Error).message}</em>
    ));

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          ErrorBoundary,
          Component: mount(() => () => <Outlet />),
          children: [
            {
              id: 'search',
              path: 'search',
              validateSearch: schema,
              loader: loaderSpy,
              Component: mount<RouteProps<typeof loaderSpy, typeof schema>>(
                () => props => <b class="ok">{props.search.sort}</b>
              ),
            },
          ],
        },
      ],
      { initialEntries: ['/search?sort=asc'] }
    );
    await router.ready();

    const host = document.createElement('div');
    document.body.appendChild(host);
    const unmount = render(<RouterProvider router={router} />, host);
    cleanups.push(() => {
      unmount();
      host.remove();
      router.dispose();
    });
    await settle();

    expect(host.querySelector('.ok')!.textContent).toBe('asc');
    expect(loaderSpy).toHaveBeenCalledTimes(1);

    // Invalid query fails schema -> ErrorBoundary, loader skipped
    await router.navigate('/search?sort=invalid');
    await settle();
    expect(host.querySelector('.err')!.textContent).toBe(
      'sort must be asc or desc'
    );
    expect(loaderSpy).toHaveBeenCalledTimes(1);
  });
});

describe('loader cache (staleTime & router.invalidate, DC-32, #152)', () => {
  it('reuses cached loader data within staleTime, respects route overrides, and expires after staleTime', async () => {
    let now = 1_000;
    vi.spyOn(Date, 'now').mockImplementation(() => now);

    let aCalls = 0;
    let noCacheCalls = 0;
    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          children: [
            {
              id: 'a',
              path: 'a',
              loader: () => `a:${++aCalls}`,
            },
            {
              id: 'b',
              path: 'b',
              // Override router staleTime to disable caching for this route
              staleTime: 0,
              loader: () => `b:${++noCacheCalls}`,
            },
          ],
        },
      ],
      { initialEntries: ['/a'], staleTime: 5_000 }
    );
    await router.ready();
    cleanups.push(() => router.dispose());
    expect(router.state.loaderData.a).toBe('a:1');

    // Move to /b and back to /a within 5000ms -> /a hits cache, /b always runs
    await router.navigate('/b');
    expect(router.state.loaderData.b).toBe('b:1');
    now += 2_000;
    await router.navigate('/a');
    expect(router.state.loaderData.a).toBe('a:1');
    expect(aCalls).toBe(1);

    await router.navigate('/b');
    expect(router.state.loaderData.b).toBe('b:2');

    // Same-URL reload bypasses cache
    await router.navigate('/a');
    expect(aCalls).toBe(1);
    await router.navigate('/a');
    expect(aCalls).toBe(2);
    expect(router.state.loaderData.a).toBe('a:2');

    // Advance past staleTime -> cache expired
    await router.navigate('/b');
    now += 6_000;
    await router.navigate('/a');
    expect(aCalls).toBe(3);
    expect(router.state.loaderData.a).toBe('a:3');
  });

  it('router.invalidate clears cache and revalidates matched routes; never caches errors or redirects', async () => {
    let count = 0;
    let shouldFail = true;
    let shouldRedirect = true;

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          children: [
            { id: 'a', path: 'a', loader: () => `a:${++count}` },
            {
              id: 'flaky',
              path: 'flaky',
              loader: () => {
                if (shouldFail) throw new Error('temp');
                return 'recovered';
              },
            },
            {
              id: 'redir',
              path: 'redir',
              loader: () => (shouldRedirect ? redirect('/a') : 'stayed'),
            },
          ],
        },
      ],
      { initialEntries: ['/a'], staleTime: 60_000 }
    );
    await router.ready();
    cleanups.push(() => router.dispose());
    expect(router.state.loaderData.a).toBe('a:1');

    // Invalidate current route -> clears cache & revalidates immediately
    await router.invalidate('a');
    expect(router.state.loaderData.a).toBe('a:2');

    // Invalidate with revalidate: false -> clears cache without re-running yet
    await router.invalidate('a', { revalidate: false });
    expect(count).toBe(2);

    // Errors are not cached
    await router.navigate('/flaky');
    expect(router.state.errors).not.toBeNull();
    shouldFail = false;
    await router.navigate('/a');
    expect(router.state.loaderData.a).toBe('a:3'); // cache had been cleared
    await router.navigate('/flaky');
    expect(router.state.loaderData.flaky).toBe('recovered');

    // Redirects are not cached
    await router.navigate('/redir');
    expect(router.state.location.pathname).toBe('/a');
    shouldRedirect = false;
    await router.navigate('/redir');
    expect(router.state.location.pathname).toBe('/redir');
    expect(router.state.loaderData.redir).toBe('stayed');
  });

  it('seeds loader cache from SSR hydrationData when staleTime > 0', async () => {
    const loaderSpy = vi.fn(() => 'fresh');
    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          children: [
            { id: 'a', path: 'a', loader: loaderSpy },
            { id: 'b', path: 'b' },
          ],
        },
      ],
      {
        initialEntries: ['/a'],
        hydrationData: { loaderData: { a: 'from-ssr' } },
        staleTime: 60_000,
      }
    );
    await router.ready();
    cleanups.push(() => router.dispose());

    await router.navigate('/b');
    await router.navigate('/a');
    expect(loaderSpy).not.toHaveBeenCalled();
    expect(router.state.loaderData.a).toBe('from-ssr');
  });
});

describe('intent preload (preloadRoute & <Link preload />, DC-32, #152)', () => {
  it('preloadRoute loads lazy chunks and warms loader cache when staleTime > 0', async () => {
    const lazySpy = vi.fn(async () => ({
      default: mount<RouteProps>(() => props => (
        <p class="lazy">{String(props.loaderData)}</p>
      )),
      loader: loaderSpy,
    }));
    const loaderSpy = vi.fn(() => 'PRELOADED');

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          children: [
            { id: 'home', index: true },
            { id: 'lazy', path: 'lazy', lazy: lazySpy },
          ],
        },
      ],
      { initialEntries: ['/'], staleTime: 60_000 }
    );
    await router.ready();
    cleanups.push(() => router.dispose());

    // Deduplicates concurrent preloads
    await Promise.all([
      router.preloadRoute('/lazy'),
      router.preloadRoute('/lazy'),
    ]);
    expect(lazySpy).toHaveBeenCalledTimes(1);
    expect(loaderSpy).toHaveBeenCalledTimes(1);

    // Navigating now reuses warmed cache -> loader NOT called a second time
    await router.navigate('/lazy');
    expect(loaderSpy).toHaveBeenCalledTimes(1);
    expect(router.state.loaderData.lazy).toBe('PRELOADED');
  });

  it('<Link preload="intent"> preloads after delay on hover/focus, cancels on quick leave, and chains user handlers', async () => {
    vi.useFakeTimers();
    cleanups.push(() => vi.useRealTimers());

    const lazyHover = vi.fn(async () => ({
      default: mount(() => () => <p>hover</p>),
    }));
    const lazyRender = vi.fn(async () => ({
      default: mount(() => () => <p>render</p>),
    }));
    const lazyNone = vi.fn(async () => ({
      default: mount(() => () => <p>none</p>),
    }));
    const userEnter = vi.fn();

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          Component: mount(() => () => (
            <nav>
              <Link
                id="intent"
                to="/hover"
                preload="intent"
                onMouseEnter={userEnter}
              >
                hover
              </Link>
              <Link id="render" to="/eager" preload="render">
                eager
              </Link>
              <NavLink id="optout" to="/none" preload="none">
                none
              </NavLink>
            </nav>
          )),
          children: [
            { id: 'hover', path: 'hover', lazy: lazyHover },
            { id: 'eager', path: 'eager', lazy: lazyRender },
            { id: 'none', path: 'none', lazy: lazyNone },
          ],
        },
      ],
      {
        initialEntries: ['/'],
        defaultPreload: 'intent',
        preloadDelay: 50,
      }
    );
    await router.ready();

    const host = document.createElement('div');
    document.body.appendChild(host);
    const unmount = render(<RouterProvider router={router} />, host);
    cleanups.push(() => {
      unmount();
      host.remove();
      router.dispose();
    });
    await nextTick();

    const intentEl = host.querySelector('#intent')!;
    const optOutEl = host.querySelector('#optout')!;

    // `preload` is stripped from rendered DOM attributes
    expect(intentEl.getAttribute('preload')).toBeNull();
    // `preload="render"` fired immediately on mount
    expect(lazyRender).toHaveBeenCalledTimes(1);

    // Hover and leave before 50ms -> cancelled!
    intentEl.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    expect(userEnter).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(30);
    intentEl.dispatchEvent(new MouseEvent('mouseleave', { bubbles: true }));
    vi.advanceTimersByTime(50);
    expect(lazyHover).not.toHaveBeenCalled();

    // Focus and hold past 50ms -> preloads!
    intentEl.dispatchEvent(new FocusEvent('focus'));
    vi.advanceTimersByTime(50);
    expect(lazyHover).toHaveBeenCalledTimes(1);

    // preload="none" overrides defaultPreload="intent"
    optOutEl.dispatchEvent(new MouseEvent('mouseenter', { bubbles: true }));
    vi.advanceTimersByTime(100);
    expect(lazyNone).not.toHaveBeenCalled();
  });
});
