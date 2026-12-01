import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as core from 'lithent';
import { h, lmount, mount, mountCallback, nextTick, render } from 'lithent';
import {
  Link,
  NavLink,
  Outlet,
  RouterProvider,
  createMemoryRouter,
  data,
  useLocation,
  useMatches,
  useNavigate,
  useNavigation,
  useParams,
  useRouteLoaderData,
  useSearchParams,
} from '../index';
import type {
  RouteErrorBoundaryProps,
  RouteObject,
  RouteProps,
  Router,
} from '../index';

let thrown: unknown[];
let cleanups: (() => void)[];
const realQueueMicrotask = globalThis.queueMicrotask;
beforeEach(() => {
  thrown = [];
  cleanups = [];
  vi.stubGlobal('queueMicrotask', (task: () => void) =>
    realQueueMicrotask(() => {
      try {
        task();
      } catch (error) {
        thrown.push(error);
      }
    })
  );
});
afterEach(() => {
  cleanups.forEach(cleanup => cleanup());
  vi.unstubAllGlobals();
});

const settle = async () => {
  for (let i = 0; i < 8; i++) {
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};
const msg = (error: unknown) => (error as Error).message;

const show = async (router: Router) => {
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
  return host;
};

const click = (element: Element, init: MouseEventInit = {}) =>
  element.dispatchEvent(
    new MouseEvent('click', {
      bubbles: true,
      cancelable: true,
      button: 0,
      ...init,
    })
  );

it('runs on the core the env asks for', () => {
  expect('deferRender' in core).toBe(process.env.LITHENT_CORE === 'concurrent');
});

describe('drawing and navigating', () => {
  const recipeLoader = ({
    params,
  }: {
    params: Record<string, string | undefined>;
  }) => ({
    title: `${params.category}/${params.recipe}`,
  });
  const setups: string[] = [];
  const Root = mount(() => () => (
    <main>
      <nav>
        <NavLink
          to="/pasta"
          class={({ isActive }) => (isActive ? 'on' : 'off')}
        >
          pasta
        </NavLink>
        <Link to="/soups/miso">miso</Link>
      </nav>
      <Outlet />
    </main>
  ));
  const Category = mount<RouteProps<() => string>>(() => {
    setups.push('category');
    return props => (
      <section>
        <h1>{props.loaderData}</h1>
        {[<Sorter key={props.params.category} />]}
        <Outlet />
      </section>
    );
  });
  const Sorter = mount(() => {
    setups.push('sorter');
    return () => <i>sort</i>;
  });
  const Recipe = mount<RouteProps<typeof recipeLoader>>(() => props => (
    <article>
      <Link to="..">back</Link>
      <b>{props.loaderData.title}</b>
    </article>
  ));
  const routes: RouteObject[] = [
    {
      path: '/',
      Component: Root,
      children: [
        { index: true, Component: mount(() => () => <p>home</p>) },
        {
          path: ':category',
          id: 'category',
          loader: ({ params }) => params.category!.toUpperCase(),
          Component: Category,
          children: [
            { path: ':recipe', loader: recipeLoader, Component: Recipe },
          ],
        },
      ],
    },
  ];

  it('draws the matches with their loader data and navigates with Link', async () => {
    setups.length = 0;
    const router = createMemoryRouter(routes, {
      initialEntries: ['/pasta/carbonara'],
    });
    const host = await show(router);
    expect(host.querySelector('h1')!.textContent).toBe('PASTA');
    expect(host.querySelector('b')!.textContent).toBe('pasta/carbonara');
    expect(host.querySelector('nav a')!.getAttribute('class')).toBe('on');
    expect(host.querySelector('nav a')!.getAttribute('aria-current')).toBe(
      'page'
    );

    // A relative link starts from its route: ".." from the recipe is the category.
    expect(host.querySelector('article a')!.getAttribute('href')).toBe(
      '/pasta'
    );
    click(host.querySelector('nav a:nth-child(2)')!);
    await settle();
    expect(router.state.location.pathname).toBe('/soups/miso');
    expect(host.querySelector('h1')!.textContent).toBe('SOUPS');
    expect(host.querySelector('b')!.textContent).toBe('soups/miso');
    expect(host.querySelector('nav a')!.getAttribute('class')).toBe('off');
    expect(host.querySelector('nav a')!.getAttribute('aria-current')).toBe(
      null
    );
    // The same route with new params keeps its instance; the keyed child is new (DC-7).
    expect(setups).toEqual(['category', 'sorter', 'sorter']);
    expect(thrown).toEqual([]);
  });

  it('leaves modified clicks, other targets and prevented clicks to the browser', async () => {
    const router = createMemoryRouter([
      {
        path: '/',
        Component: mount(() => () => (
          <div>
            <Link to="/a" target="_blank" id="blank">
              a
            </Link>
            <Link
              to="/a"
              id="plain"
              onClick={(e: MouseEvent) => e.preventDefault()}
            >
              a
            </Link>
            <Link to="/a" id="meta">
              a
            </Link>
          </div>
        )),
        children: [{ path: 'a' }],
      },
    ]);
    const host = await show(router);
    // What the browser would do with these is not the test: keep jsdom from
    // trying (it runs after the link's own handler).
    const keep = (event: Event) => event.preventDefault();
    document.addEventListener('click', keep);
    cleanups.push(() => document.removeEventListener('click', keep));
    click(host.querySelector('#blank')!);
    click(host.querySelector('#plain')!);
    click(host.querySelector('#meta')!, { metaKey: true });
    await settle();
    expect(router.state.location.pathname).toBe('/');
  });

  it('NavLink is pending while its location loads', async () => {
    let finish = () => {};
    const router = createMemoryRouter([
      {
        path: '/',
        Component: mount(() => () => (
          <div>
            <NavLink
              to="/slow"
              class={({ isPending }) => (isPending ? 'pending' : '')}
            >
              slow
            </NavLink>
            <Outlet />
          </div>
        )),
        children: [
          {
            path: 'slow',
            loader: () => new Promise<void>(resolve => (finish = resolve)),
          },
        ],
      },
    ]);
    const host = await show(router);
    click(host.querySelector('a')!);
    await settle();
    expect(host.querySelector('a')!.getAttribute('class')).toBe('pending');
    finish();
    await settle();
    expect(host.querySelector('a')!.getAttribute('class')).toBe('');
  });
});

describe('read functions are exact from the first render (RQ-17)', () => {
  const seen: unknown[] = [];
  const Panel = mount(() => {
    const params = useParams();
    const location = useLocation();
    const data = useRouteLoaderData<string>('category');
    const matches = useMatches();
    seen.push([
      'setup',
      params.value.category,
      location.value.pathname,
      data.value,
      matches.value.length,
    ]);
    return () => {
      seen.push([
        'render',
        params.value.category,
        location.value.pathname,
        data.value,
      ]);
      return <em>{params.value.category}</em>;
    };
  });
  const LPanel = lmount(() => {
    const params = useParams();
    seen.push(['lmount', params.value.category]);
    return () => <s>{params.value.category}</s>;
  });
  let toggle = () => {};
  const Page = mount(renew => {
    let open = false;
    toggle = () => {
      open = !open;
      renew();
    };
    return () => (
      <div>
        <Panel />
        {open ? <Panel /> : null}
        {open ? <LPanel /> : null}
        {open ? <Outlet /> : null}
      </div>
    );
  });
  const routes: RouteObject[] = [
    {
      path: '/:category',
      id: 'category',
      loader: ({ params }) => `data ${params.category}`,
      Component: Page,
      children: [{ index: true, Component: mount(() => () => <u>child</u>) }],
    },
  ];

  it('in the first build, when mounted later, in lmount, and after navigating', async () => {
    seen.length = 0;
    const router = createMemoryRouter(routes, { initialEntries: ['/pasta'] });
    const host = await show(router);
    expect(seen).toEqual([
      ['setup', 'pasta', '/pasta', 'data pasta', 1 + 1],
      ['render', 'pasta', '/pasta', 'data pasta'],
    ]);
    seen.length = 0;
    toggle();
    await settle();
    // Mounted later, inside a component already on screen: still exact.
    expect(seen).toContainEqual(['setup', 'pasta', '/pasta', 'data pasta', 2]);
    expect(seen).toContainEqual(['lmount', 'pasta']);
    expect(seen.every(e => (e as unknown[])[1] === 'pasta')).toBe(true);
    // The Outlet mounted later draws the child route before the screen is painted.
    expect(host.querySelector('u')!.textContent).toBe('child');
    seen.length = 0;
    await router.navigate('/soups');
    await settle();
    expect(seen).toContainEqual(['render', 'soups', '/soups', 'data soups']);
    expect(host.querySelectorAll('em')[1].textContent).toBe('soups');
    expect(thrown).toEqual([]);
  });

  it('useNavigation, useSearchParams and useNavigate', async () => {
    let navigate: ReturnType<typeof useNavigate> = async () => {};
    let setSearch: (next: string) => unknown = () => {};
    const states: string[] = [];
    const routes: RouteObject[] = [
      {
        path: '/',
        Component: mount(() => {
          const navigation = useNavigation();
          const [search, set] = useSearchParams();
          setSearch = next => set(next);
          return () => {
            states.push(navigation.value.state);
            return (
              <div>
                <i>{search.value.get('q') || ''}</i>
                <Outlet />
              </div>
            );
          };
        }),
        children: [
          {
            path: 'a',
            loader: () => 'a',
            Component: mount(() => {
              navigate = useNavigate();
              return () => <p>a</p>;
            }),
            children: [{ path: 'b', Component: mount(() => () => <p>b</p>) }],
          },
        ],
      },
    ];
    const router = createMemoryRouter(routes, { initialEntries: ['/a'] });
    const host = await show(router);
    await navigate('b');
    await settle();
    expect(router.state.location.pathname).toBe('/a/b');
    setSearch('q=x');
    await settle();
    expect(host.querySelector('i')!.textContent).toBe('x');
    expect(states).toContain('loading');
  });
});

describe('one RouterProvider per document (DC-20)', () => {
  it('refuses a second one, and takes one again after the first is gone', async () => {
    const make = () =>
      createMemoryRouter([
        { path: '/', Component: mount(() => () => <p>x</p>) },
      ]);
    const first = make();
    const host = document.createElement('div');
    const unmount = render(<RouterProvider router={first} />, host);
    await settle();
    expect(() =>
      render(<RouterProvider router={make()} />, document.createElement('div'))
    ).toThrow('A RouterProvider is already mounted');
    unmount();
    const second = document.createElement('div');
    const unmountSecond = render(<RouterProvider router={make()} />, second);
    await settle();
    expect(second.innerHTML).toBe('<p>x</p>');
    unmountSecond();
  });
});

describe('error views (DC-11)', () => {
  const ErrorView = (name: string) =>
    mount<RouteErrorBoundaryProps>(() => ({ error, params }) => (
      <em>
        {name}: {msg(error)} {String(params.id || '')}
      </em>
    ));

  it('a loader error, a render error, and a navigation that clears them', async () => {
    let pageBad = false;
    let renewPage = () => {};
    const routes: RouteObject[] = [
      {
        path: '/',
        Component: mount(() => () => (
          <section>
            <h1>layout</h1>
            <Outlet />
          </section>
        )),
        ErrorBoundary: ErrorView('layout'),
        children: [
          {
            path: 'posts/:id',
            loader: ({ params }) => {
              if (params.id === 'bad') throw new Error('loader');
              return params.id;
            },
            Component: mount<RouteProps>(renew => {
              renewPage = renew;
              return props => {
                if (pageBad) throw new Error('render');
                return <p>post {String(props.loaderData)}</p>;
              };
            }),
            ErrorBoundary: ErrorView('post'),
          },
        ],
      },
    ];
    const router = createMemoryRouter(routes, { initialEntries: ['/posts/1'] });
    const host = await show(router);
    expect(host.innerHTML).toBe(
      '<section><h1>layout</h1><p>post 1</p></section>'
    );

    await router.navigate('/posts/bad');
    await settle();
    expect(host.innerHTML).toBe(
      '<section><h1>layout</h1><em>post: loader bad</em></section>'
    );

    await router.navigate('/posts/2');
    await settle();
    expect(host.innerHTML).toBe(
      '<section><h1>layout</h1><p>post 2</p></section>'
    );

    pageBad = true;
    renewPage();
    await settle();
    expect(host.innerHTML).toBe(
      '<section><h1>layout</h1><em>post: render 2</em></section>'
    );

    // Same route, new params: the error view goes away (it is reset after the
    // new route element is handed over).
    pageBad = false;
    await router.navigate('/posts/3');
    await settle();
    expect(host.innerHTML).toBe(
      '<section><h1>layout</h1><p>post 3</p></section>'
    );
    expect(thrown).toEqual([]);
  });

  it('without any error view: the default one, for render errors and 404s too', async () => {
    let bad = false;
    let renew = () => {};
    const router = createMemoryRouter([
      {
        path: '/',
        Component: mount(r => {
          renew = r;
          return () => {
            if (bad) throw new Error('oops');
            return <p>ok</p>;
          };
        }),
      },
    ]);
    const host = await show(router);
    bad = true;
    renew();
    await settle();
    expect(host.innerHTML).toBe(
      '<div><h2>Unexpected Application Error!</h2><p>oops</p></div>'
    );
    bad = false;
    await router.navigate('/nowhere');
    await settle();
    expect(host.innerHTML).toBe('<h2>404 Not Found</h2>');
    expect(thrown).toEqual([]);
  });

  it('a thrown data() reaches the error view as an error response', async () => {
    const router = createMemoryRouter(
      [
        {
          path: '/',
          ErrorBoundary: mount<RouteErrorBoundaryProps>(() => ({ error }) => (
            <em>{(error as { status: number }).status}</em>
          )),
          loader: () => {
            throw data('gone', 410);
          },
          Component: mount(() => () => <p>never</p>),
        },
      ],
      { hydrationData: { loaderData: {} } }
    );
    const host = await show(router);
    await router.navigate('/');
    await settle();
    expect(host.innerHTML).toBe('<em>410</em>');
  });
});

describe('HydrateFallback (DC-21)', () => {
  it('draws the fallback of the first match still waiting, then the page', async () => {
    let finish = (_: string) => {};
    const routes: RouteObject[] = [
      {
        path: '/',
        Component: mount(() => () => (
          <main>
            <Outlet />
          </main>
        )),
        children: [
          {
            path: 'a',
            loader: () => new Promise<string>(resolve => (finish = resolve)),
            HydrateFallback: mount(() => () => <i>loading</i>),
            Component: mount<RouteProps>(() => props => (
              <p>{String(props.loaderData)}</p>
            )),
          },
        ],
      },
    ];
    const router = createMemoryRouter(routes, { initialEntries: ['/a'] });
    const host = document.createElement('div');
    const unmount = render(<RouterProvider router={router} />, host);
    cleanups.push(() => (unmount(), router.dispose()));
    await settle();
    expect(router.state.initialized).toBe(false);
    expect(host.innerHTML).toBe('<main><i>loading</i></main>');
    finish('ready');
    await settle();
    expect(host.innerHTML).toBe('<main><p>ready</p></main>');
  });

  it('draws nothing for a route without one', async () => {
    let finish = () => {};
    const router = createMemoryRouter([
      {
        path: '/',
        loader: () => new Promise<void>(resolve => (finish = resolve)),
        Component: mount(() => () => <p>page</p>),
      },
    ]);
    const host = document.createElement('div');
    const unmount = render(<RouterProvider router={router} />, host);
    cleanups.push(() => (unmount(), router.dispose()));
    await settle();
    expect(host.innerHTML).toBe('');
    finish();
    await settle();
    expect(host.innerHTML).toBe('<p>page</p>');
  });
});

describe('subscriptions', () => {
  it('end when the components go away', async () => {
    const router = createMemoryRouter([
      {
        path: '/',
        Component: mount(() => {
          const location = useLocation();
          mountCallback(() => undefined);
          return () => (
            <div>
              {location.value.pathname}
              <Outlet />
            </div>
          );
        }),
        children: [
          {
            path: 'a',
            Component: mount(() => {
              const params = useParams();
              return () => <p>{Object.keys(params.value).length}</p>;
            }),
          },
        ],
      },
    ]);
    const subscribed: number[] = [];
    const original = router.subscribe.bind(router);
    let live = 0;
    (router as { subscribe: Router['subscribe'] }).subscribe = listener => {
      live++;
      const stop = original(listener);
      return () => {
        live--;
        return stop();
      };
    };
    await show(router);
    await router.navigate('/a');
    await settle();
    subscribed.push(live);
    await router.navigate('/');
    await settle();
    subscribed.push(live);
    expect(subscribed[0] - subscribed[1]).toBe(1);
  });
});

describe('render errors in routes, the 1.27.0 probe cases on the real router', () => {
  const View = (name: string) =>
    mount<RouteErrorBoundaryProps>(() => ({ error }) => (
      <em>
        {name}: {msg(error)}
      </em>
    ));
  const setup = async (pageView: unknown = View('page')) => {
    const flags = { page: false, layout: false };
    const renews = { page: () => {}, layout: () => {} };
    const pageCleanups: string[] = [];
    const Page = mount(renew => {
      renews.page = renew;
      mountCallback(() => () => pageCleanups.push('Page'));
      return () => {
        if (flags.page) throw new Error('page');
        return <p>page</p>;
      };
    });
    const Layout = mount(renew => {
      renews.layout = renew;
      return () => {
        if (flags.layout) throw new Error('layout');
        return (
          <section>
            <h1>layout</h1>
            <Outlet />
          </section>
        );
      };
    });
    const routes: RouteObject[] = [
      {
        path: '/',
        Component: mount(() => () => (
          <div>
            <Outlet />
          </div>
        )),
        ErrorBoundary: View('root'),
        children: [
          {
            path: 'l',
            Component: Layout,
            ErrorBoundary: View('layout'),
            children: [
              {
                path: 'p',
                Component: Page,
                ErrorBoundary: (pageView || undefined) as never,
              },
              {
                path: 'boom',
                Component: mount(() => () => {
                  throw new Error('nav');
                }),
                ErrorBoundary: View('page'),
              },
            ],
          },
        ],
      },
    ];
    const router = createMemoryRouter(routes, { initialEntries: ['/l/p'] });
    const host = await show(router);
    return { router, host, flags, renews, pageCleanups };
  };
  const ok = '<div><section><h1>layout</h1><p>page</p></section></div>';
  const pageError =
    '<div><section><h1>layout</h1><em>page: page</em></section></div>';

  it('a page that throws on its own update', async () => {
    const t = await setup();
    expect(t.host.innerHTML).toBe(ok);
    t.flags.page = true;
    t.renews.page();
    await settle();
    expect(t.host.innerHTML).toBe(pageError);
    expect(t.pageCleanups).toEqual(['Page']);
    expect(thrown).toEqual([]);
  });

  it('no page error view: the layout one takes it', async () => {
    const t = await setup(null);
    t.flags.page = true;
    t.renews.page();
    await settle();
    expect(t.host.innerHTML).toBe('<div><em>layout: page</em></div>');
    expect(thrown).toEqual([]);
  });

  it('an update from above that keeps the page instance', async () => {
    const t = await setup();
    t.flags.page = true;
    t.renews.layout();
    await settle();
    expect(t.host.innerHTML).toBe(pageError);
    expect(thrown).toEqual([]);
  });

  it("the layout's own render error goes to the layout error view", async () => {
    const t = await setup();
    t.flags.layout = true;
    t.renews.layout();
    await settle();
    expect(t.host.innerHTML).toBe('<div><em>layout: layout</em></div>');
    expect(thrown).toEqual([]);
  });

  it('an error view that throws goes one level up', async () => {
    const t = await setup(
      mount(() => () => {
        throw new Error('view');
      })
    );
    t.flags.page = true;
    t.renews.page();
    await settle();
    expect(t.host.innerHTML).toBe('<div><em>layout: view</em></div>');
    expect(thrown).toEqual([]);
  });

  it('navigating to a page that throws, then away', async () => {
    const t = await setup();
    await t.router.navigate('/l/boom');
    await settle();
    expect(t.host.innerHTML).toBe(
      '<div><section><h1>layout</h1><em>page: nav</em></section></div>'
    );
    expect(t.pageCleanups).toEqual(['Page']);
    await t.router.navigate('/l/p');
    await settle();
    expect(t.host.innerHTML).toBe(ok);
    expect(thrown).toEqual([]);
  });

  it('first render: a page that throws shows its error view', async () => {
    const router = createMemoryRouter(
      [
        {
          path: '/',
          Component: mount(() => () => (
            <section>
              <Outlet />
            </section>
          )),
          ErrorBoundary: View('layout'),
          children: [
            {
              path: 'x',
              Component: mount(() => () => {
                throw new Error('first');
              }),
              ErrorBoundary: View('page'),
            },
            {
              path: 'y',
              Component: mount(() => () => {
                throw new Error('first');
              }),
            },
          ],
        },
      ],
      { initialEntries: ['/x'] }
    );
    const host = await show(router);
    expect(host.innerHTML).toBe('<section><em>page: first</em></section>');
    await router.navigate('/y');
    await settle();
    expect(host.innerHTML).toBe('<em>layout: first</em>');
  });

  it('concurrent: a deferred update that throws in a later slice', async () => {
    const c = core as unknown as {
      deferRender?: (fn: () => void) => void;
      whenIdle?: () => Promise<void>;
    };
    if (!c.deferRender) return;
    const t = await setup();
    c.deferRender(() => {
      t.flags.page = true;
      t.renews.layout();
    });
    await c.whenIdle!();
    await settle();
    expect(t.host.innerHTML).toBe(pageError);
    expect(thrown).toEqual([]);
  });

  it('an error outside the router is reported as before', async () => {
    let bad = false;
    let renewShell = () => {};
    const router = createMemoryRouter([
      { path: '/', Component: mount(() => () => <p>x</p>) },
    ]);
    await router.ready();
    const Shell = mount(renew => {
      renewShell = renew;
      return () => {
        if (bad) throw new Error('shell');
        return <RouterProvider router={router} />;
      };
    });
    const host = document.createElement('div');
    const unmount = render(<Shell />, host);
    cleanups.push(() => (unmount(), router.dispose()));
    bad = true;
    renewShell();
    await settle();
    expect(thrown.map(msg)).toEqual(['shell']);
    expect(host.innerHTML).toBe('<p>x</p>');
  });
});

describe('priority (DC-9)', () => {
  const make = (priority: 'auto' | 'sync' | 'deferred') =>
    createMemoryRouter(
      [
        {
          path: '/',
          Component: mount(() => () => (
            <div>
              <Outlet />
            </div>
          )),
          children: [
            { index: true, Component: mount(() => () => <p>home</p>) },
            { path: 'next', Component: mount(() => () => <p>next</p>) },
          ],
        },
      ],
      { priority }
    );
  const c = core as unknown as { whenIdle?: () => Promise<void> };

  it('sync draws the new screen in the next microtask on both cores', async () => {
    const router = make('sync');
    const host = await show(router);
    await router.navigate('/next');
    await nextTick();
    expect(host.innerHTML).toBe('<div><p>next</p></div>');
  });

  it('auto and deferred draw it in the low lane on the concurrent core, at once on base', async () => {
    for (const priority of ['auto', 'deferred'] as const) {
      const router = make(priority);
      const host = await show(router);
      await router.navigate('/next');
      await nextTick();
      expect(host.innerHTML).toBe(
        c.whenIdle ? '<div><p>home</p></div>' : '<div><p>next</p></div>'
      );
      if (c.whenIdle) await c.whenIdle();
      await settle();
      expect(host.innerHTML).toBe('<div><p>next</p></div>');
      cleanups.pop()!();
    }
  });
});
