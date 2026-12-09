import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, mount, nextTick, render } from 'lithent';
import { renderToString } from 'lithent/ssr';
import {
  Form,
  Link,
  NavLink,
  Outlet,
  RouterProvider,
  createHashHistory,
  createHashRouter,
  createMemoryRouter,
  createRouterHooks,
  redirect,
  useLocation,
  useViewTransitionState,
} from '../index';
import type { RouteObject, RouteProps } from '../index';
import { StaticRouterProvider, createStaticHandler } from '../server';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
  window.history.replaceState(null, '', '/');
  delete (document as unknown as { startViewTransition?: unknown })
    .startViewTransition;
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

describe('createHashHistory & createHashRouter (#163)', () => {
  it('reads/writes #/path, prefixes Link & Form hrefs with #, and deduplicates popstate + hashchange', async () => {
    window.history.replaceState(null, '', '/index.html#/posts/1?sort=asc');

    const router = createHashRouter([
      {
        id: 'root',
        path: '/',
        Component: mount(() => () => (
          <div>
            <Link to="/about" id="about-link">
              About
            </Link>
            <Form method="get" action="/search" id="search-form">
              <input name="q" value="hash" />
              <button type="submit">Go</button>
            </Form>
            <Outlet />
          </div>
        )),
        children: [
          {
            id: 'post',
            path: 'posts/:id',
            loader: ({ params, request }) => ({
              id: params.id!,
              sort: new URL(request.url).searchParams.get('sort'),
            }),
            Component: mount<
              RouteProps<() => { id: string; sort: string | null }>
            >(() => p => (
              <span id="post">
                {p.loaderData.id}:{p.loaderData.sort}
              </span>
            )),
          },
          {
            id: 'about',
            path: 'about',
            Component: mount(() => () => <span id="about">ABOUT</span>),
          },
          {
            id: 'search',
            path: 'search',
            Component: mount(() => {
              const loc = useLocation();
              return () => <span id="search">{loc.value.search}</span>;
            }),
          },
        ],
      },
    ]);
    cleanups.push(() => router.dispose());
    await router.ready();

    const { host } = mountInto(<RouterProvider router={router} />);
    await flush();

    expect(host.querySelector('#post')!.textContent).toBe('1:asc');
    expect(
      (host.querySelector('#about-link') as HTMLAnchorElement).getAttribute(
        'href'
      )
    ).toBe('#/about');
    expect(
      (host.querySelector('#search-form') as HTMLFormElement).getAttribute(
        'action'
      )
    ).toBe('#/search');

    // Click <Link> -> updates window.location.hash and renders /about
    (host.querySelector('#about-link') as HTMLAnchorElement).click();
    await flush();
    expect(window.location.hash).toBe('#/about');
    expect(host.querySelector('#about')!.textContent).toBe('ABOUT');

    // Submit GET <Form> -> updates window.location.hash with search
    const form = host.querySelector('#search-form') as HTMLFormElement;
    form.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    await flush();
    expect(window.location.hash).toBe('#/search?q=hash');
    expect(host.querySelector('#search')!.textContent).toBe('?q=hash');

    // External hashchange + redundant popstate only notifies listener once
    const history = createHashHistory(window);
    const spy = vi.fn();
    const unlisten = history.listen(spy);
    cleanups.push(unlisten);

    window.location.hash = '#/posts/9?sort=desc';
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    window.dispatchEvent(new PopStateEvent('popstate'));
    await flush();

    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0].pathname).toBe('/posts/9');
    expect(host.querySelector('#post')!.textContent).toBe('9:desc');
  });

  it('handles basename and null origin (e.g. file://) safely', async () => {
    const fakeWin = {
      location: {
        origin: 'null',
        pathname: '/app/index.html',
        search: '',
        hash: '#/sub/hello',
      },
      history: {
        state: null as unknown,
        pushState(state: unknown, _t: string, url: string) {
          this.state = state;
          const idx = url.indexOf('#');
          fakeWin.location.hash = idx >= 0 ? url.slice(idx) : '';
        },
        replaceState(state: unknown, _t: string, url: string) {
          this.state = state;
          const idx = url.indexOf('#');
          fakeWin.location.hash = idx >= 0 ? url.slice(idx) : '';
        },
        go() {},
      },
      addEventListener() {},
      removeEventListener() {},
    } as unknown as Window;

    const router = createHashRouter(
      [
        {
          id: 'hello',
          path: '/hello',
          loader: ({ request }) => new URL(request.url).pathname,
          Component: mount<RouteProps<() => string>>(() => p => (
            <span id="hello">{p.loaderData}</span>
          )),
        },
        {
          id: 'bye',
          path: '/bye',
          Component: mount(() => () => <span id="bye">BYE</span>),
        },
      ],
      { window: fakeWin, basename: '/sub' }
    );
    cleanups.push(() => router.dispose());
    await router.ready();

    expect(router.createHref('/bye')).toBe('#/sub/bye');
    expect(router.state.loaderData.hello).toBe('/sub/hello');

    await router.navigate('/bye');
    expect(fakeWin.location.hash).toBe('#/sub/bye');
  });
});

describe('View Transitions & useViewTransitionState (#163)', () => {
  it('wraps DOM commit in document.startViewTransition, updates useViewTransitionState, and forwards from Link/NavLink/Form', async () => {
    let finishTransition!: () => void;
    const startViewTransition = vi.fn((cb: () => Promise<void>) => {
      void cb();
      return {
        finished: new Promise<void>(resolve => {
          finishTransition = resolve;
        }),
      };
    });
    (
      document as unknown as {
        startViewTransition?: typeof startViewTransition;
      }
    ).startViewTransition = startViewTransition;

    const Home = mount(() => {
      const toDetail = useViewTransitionState('/detail');
      const toOther = useViewTransitionState('/other');
      return () => (
        <div>
          <span id="vt-detail">{String(toDetail.value)}</span>
          <span id="vt-other">{String(toOther.value)}</span>
          <Link to="/detail" viewTransition id="vt-link">
            Detail
          </Link>
          <NavLink to="/other" viewTransition id="vt-navlink">
            Other
          </NavLink>
          <Form method="post" action="/save" viewTransition id="vt-form">
            <button type="submit">Save</button>
          </Form>
        </div>
      );
    });

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          Component: mount(() => {
            const toDetail = useViewTransitionState('/detail');
            return () => (
              <div>
                <span id="root-vt">{String(toDetail.value)}</span>
                <Outlet />
              </div>
            );
          }),
          children: [
            { id: 'home', index: true, Component: Home },
            {
              id: 'detail',
              path: 'detail',
              Component: mount(() => () => <span id="detail">DETAIL</span>),
            },
            {
              id: 'other',
              path: 'other',
              Component: mount(() => () => <span id="other">OTHER</span>),
            },
            {
              id: 'save',
              path: 'save',
              action: () => redirect('/detail'),
            },
          ],
        },
      ],
      { initialEntries: ['/'] }
    );
    cleanups.push(() => router.dispose());
    await router.ready();

    const { host } = mountInto(<RouterProvider router={router} />);
    await flush();

    const link = host.querySelector('#vt-link') as HTMLAnchorElement;
    // viewTransition prop must not leak onto DOM <a>
    expect(link.hasAttribute('viewTransition')).toBe(false);
    expect(link.hasAttribute('viewtransition')).toBe(false);
    expect(host.querySelector('#root-vt')!.textContent).toBe('false');

    // 1. Click <Link viewTransition>
    link.click();
    await flush();
    expect(startViewTransition).toHaveBeenCalledTimes(1);
    expect(host.querySelector('#root-vt')!.textContent).toBe('true');
    expect(host.querySelector('#detail')!.textContent).toBe('DETAIL');

    // Resolving transition.finished resets useViewTransitionState back to false
    finishTransition();
    await flush();
    expect(host.querySelector('#root-vt')!.textContent).toBe('false');

    // 2. Navigate back and submit <Form method="post" viewTransition> (redirect keeps viewTransition)
    await router.navigate('/');
    await flush();
    const form = host.querySelector('#vt-form') as HTMLFormElement;
    expect(form.hasAttribute('viewTransition')).toBe(false);
    form.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    await flush();
    expect(startViewTransition).toHaveBeenCalledTimes(2);
    expect(host.querySelector('#root-vt')!.textContent).toBe('true');
    finishTransition();
    await flush();
    expect(host.querySelector('#root-vt')!.textContent).toBe('false');

    // 3. Bound hook via createRouterHooks(router)
    const hooks = createRouterHooks(router);
    const Indicator = mount(() => {
      const vt = hooks.useViewTransitionState('/other');
      return () => <span id="bound-vt">{String(vt.value)}</span>;
    });
    const { host: boundHost } = mountInto(<Indicator />);
    await flush();
    expect(boundHost.querySelector('#bound-vt')!.textContent).toBe('false');

    await router.navigate('/other', { viewTransition: true });
    await flush();
    expect(boundHost.querySelector('#bound-vt')!.textContent).toBe('true');
    finishTransition();
    await flush();
    expect(boundHost.querySelector('#bound-vt')!.textContent).toBe('false');
  });

  it('degrades gracefully without document.startViewTransition and renders safely in SSR', async () => {
    expect(
      (document as Document & { startViewTransition?: unknown })
        .startViewTransition
    ).toBeUndefined();

    const router = createMemoryRouter(
      [
        {
          id: 'a',
          path: '/',
          Component: mount(() => () => <span id="a">A</span>),
        },
        {
          id: 'b',
          path: '/b',
          Component: mount(() => () => <span id="b">B</span>),
        },
      ],
      { initialEntries: ['/'] }
    );
    cleanups.push(() => router.dispose());
    await router.ready();

    const { host } = mountInto(<RouterProvider router={router} />);
    await flush();
    await router.navigate('/b', { viewTransition: true });
    await flush();
    expect(host.querySelector('#b')!.textContent).toBe('B');

    // SSR renders inert false without throwing
    const ssrRoutes: RouteObject[] = [
      {
        id: 'ssr',
        path: '/',
        Component: mount(() => {
          const vt = useViewTransitionState('/b');
          return () => <div id="ssr-vt">{String(vt.value)}</div>;
        }),
      },
    ];
    const handler = createStaticHandler(ssrRoutes);
    const ctx = await handler.query(new Request('http://localhost/'));
    if (ctx instanceof Response) throw new Error('unexpected redirect');
    const html = renderToString(<StaticRouterProvider context={ctx} />);
    expect(html).toContain('<div id="ssr-vt">false</div>');
  });
});
