import { afterEach, describe, expect, it } from 'vitest';
import { h, mount, nextTick, render } from 'lithent';
import {
  Link,
  NavLink,
  Outlet,
  RouterProvider,
  createMemoryRouter,
  createRouterHooks,
  useLocation,
  useParams,
} from '../index';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};

describe('createRouterHooks & isolated RouterProvider (DC-29, #153)', () => {
  it('mounts an isolated memory router alongside the main RouterProvider without conflict', async () => {
    const main = createMemoryRouter(
      [
        {
          path: '/',
          id: 'main-root',
          loader: () => 'MAIN',
          Component: mount(() => () => (
            <div class="main">
              <Outlet />
            </div>
          )),
          children: [
            { path: 'page/:slug', Component: mount(() => () => <p>main</p>) },
          ],
        },
      ],
      { initialEntries: ['/page/hello'] }
    );
    const widget = createMemoryRouter(
      [
        {
          path: '/',
          id: 'widget-root',
          loader: () => 'WIDGET',
          Component: mount(() => () => (
            <section class="widget">
              <Link to="/tab/two">go two</Link>
              <Outlet />
            </section>
          )),
          children: [
            {
              path: 'tab/:tab',
              id: 'widget-tab',
              loader: ({ params }) => `tab:${params.tab}`,
              Component: mount(() => () => <span class="tab">tab</span>),
            },
          ],
        },
      ],
      { initialEntries: ['/tab/one?q=1'] }
    );
    await Promise.all([main.ready(), widget.ready()]);

    const widgetHooks = createRouterHooks(widget);

    let showLate = false;
    let renewHost = () => {};

    const LateWidgetInspector = mount(() => {
      const params = widgetHooks.useParams();
      const location = widgetHooks.useLocation();
      const navigation = widgetHooks.useNavigation();
      const matches = widgetHooks.useMatches();
      const rootData = widgetHooks.useRouteLoaderData<string>('widget-root');
      const tabData = widgetHooks.useRouteLoaderData<string>('widget-tab');
      const [search, setSearch] = widgetHooks.useSearchParams();
      const navigate = widgetHooks.useNavigate();
      return () => (
        <aside>
          <span class="w-params">{params.value.tab}</span>
          <span class="w-loc">{location.value.pathname}</span>
          <span class="w-nav">{navigation.value.state}</span>
          <span class="w-matches">
            {matches.value.map(m => m.id).join(',')}
          </span>
          <span class="w-data">
            {rootData.value}/{tabData.value}
          </span>
          <span class="w-search">{search.value.get('q') || ''}</span>
          <button
            class="w-set-search"
            onClick={() => setSearch({ q: 'updated' })}
          >
            search
          </button>
          <button class="w-go" onClick={() => navigate('/tab/three')}>
            go
          </button>
        </aside>
      );
    });

    const MainLateInspector = mount(() => {
      const params = useParams();
      const location = useLocation();
      return () => (
        <div class="main-late">
          {params.value.slug}@{location.value.pathname}
        </div>
      );
    });

    const App = mount(renew => {
      renewHost = renew;
      return () => (
        <div>
          <RouterProvider router={main} />
          <RouterProvider router={widget} isolated />
          {showLate && <LateWidgetInspector />}
          {showLate && <MainLateInspector />}
        </div>
      );
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const unmount = render(<App />, host);
    cleanups.push(() => {
      unmount();
      host.remove();
      main.dispose();
      widget.dispose();
    });
    await settle();

    // Non-isolated second provider still throws (DC-20 preserved)
    const third = createMemoryRouter([{ path: '/' }]);
    await third.ready();
    cleanups.push(() => third.dispose());
    expect(() =>
      render(<RouterProvider router={third} />, document.createElement('div'))
    ).toThrow('One RouterProvider per document');

    // Late-mount both inspectors: main uses unbound hooks, widget uses bound hooks
    showLate = true;
    renewHost();
    await settle();

    expect(host.querySelector('.main-late')!.textContent).toBe(
      'hello@/page/hello'
    );
    expect(host.querySelector('.w-params')!.textContent).toBe('one');
    expect(host.querySelector('.w-loc')!.textContent).toBe('/tab/one');
    expect(host.querySelector('.w-nav')!.textContent).toBe('idle');
    expect(host.querySelector('.w-matches')!.textContent).toBe(
      'widget-root,widget-tab'
    );
    expect(host.querySelector('.w-data')!.textContent).toBe('WIDGET/tab:one');
    expect(host.querySelector('.w-search')!.textContent).toBe('1');

    // Navigate via widget's bound setSearchParams and navigate: main is untouched
    (host.querySelector('.w-set-search') as HTMLButtonElement).click();
    await settle();
    expect(host.querySelector('.w-search')!.textContent).toBe('updated');
    expect(main.state.location.pathname).toBe('/page/hello');

    (host.querySelector('.w-go') as HTMLButtonElement).click();
    await settle();
    expect(host.querySelector('.w-params')!.textContent).toBe('three');
    expect(host.querySelector('.w-data')!.textContent).toBe('WIDGET/tab:three');
    expect(main.state.location.pathname).toBe('/page/hello');

    // Link inside isolated widget navigates the widget, not the main router
    host
      .querySelector('.widget a')!
      .dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
      );
    await settle();
    expect(widget.state.location.pathname).toBe('/tab/two');
    expect(main.state.location.pathname).toBe('/page/hello');
  });

  it('unmounting an isolated RouterProvider leaves the main mounted router intact', async () => {
    const main = createMemoryRouter([
      { path: '/', Component: mount(() => () => <p>m</p>) },
    ]);
    const widget = createMemoryRouter([
      { path: '/', Component: mount(() => () => <p>w</p>) },
    ]);
    await Promise.all([main.ready(), widget.ready()]);

    const h1 = document.createElement('div');
    const h2 = document.createElement('div');
    const u1 = render(<RouterProvider router={main} />, h1);
    const u2 = render(<RouterProvider router={widget} isolated />, h2);
    cleanups.push(() => {
      u1();
      main.dispose();
      widget.dispose();
    });
    await settle();

    // Unmount isolated provider
    u2();
    await settle();

    // Main is still registered, so another non-isolated provider still throws
    const another = createMemoryRouter([{ path: '/' }]);
    await another.ready();
    cleanups.push(() => another.dispose());
    expect(() =>
      render(<RouterProvider router={another} />, document.createElement('div'))
    ).toThrow('One RouterProvider per document');

    // Unbound hooks still read main
    const Reader = mount(() => {
      const loc = useLocation();
      return () => <span>{loc.value.pathname}</span>;
    });
    const h3 = document.createElement('div');
    const u3 = render(<Reader />, h3);
    cleanups.push(u3);
    await settle();
    expect(h3.textContent).toBe('/');
  });

  it('bound useNavigate resolves relative paths against its own router, ignoring a parent RouterProvider', async () => {
    const main = createMemoryRouter(
      [
        {
          path: '/',
          Component: mount(() => () => <Outlet />),
          children: [
            {
              path: 'docs/:section',
              Component: mount(() => () => <div id="main-child" />),
            },
          ],
        },
      ],
      { initialEntries: ['/docs/intro'] }
    );
    const widget = createMemoryRouter(
      [
        {
          path: '/w',
          Component: mount(() => () => <Outlet />),
          children: [{ path: 'a' }, { path: 'b' }],
        },
      ],
      { initialEntries: ['/w/a'] }
    );
    await Promise.all([main.ready(), widget.ready()]);

    const { useNavigate: useWidgetNavigate } = createRouterHooks(widget);
    let go!: ReturnType<typeof useWidgetNavigate>;

    const InsideMain = mount(() => {
      go = useWidgetNavigate();
      return () => <span>ok</span>;
    });

    const mainWithWidget = createMemoryRouter(
      [
        {
          path: '/',
          Component: mount(() => () => <Outlet />),
          children: [{ path: 'docs/:section', Component: InsideMain }],
        },
      ],
      { initialEntries: ['/docs/intro'] }
    );
    await mainWithWidget.ready();
    const host = document.createElement('div');
    const unmount = render(<RouterProvider router={mainWithWidget} />, host);
    cleanups.push(() => {
      unmount();
      main.dispose();
      mainWithWidget.dispose();
      widget.dispose();
    });
    await settle();

    await go('../b');
    expect(widget.state.location.pathname).toBe('/w/b');
    expect(mainWithWidget.state.location.pathname).toBe('/docs/intro');
  });

  it('bound hooks work without any RouterProvider mounted and clean up subscriptions on unmount', async () => {
    const widget = createMemoryRouter([{ path: '/a' }, { path: '/b' }], {
      initialEntries: ['/a'],
    });
    await widget.ready();
    cleanups.push(() => widget.dispose());

    const { useLocation: useWidgetLocation } = createRouterHooks(widget);
    let renders = 0;
    const Panel = mount(() => {
      const loc = useWidgetLocation();
      return () => {
        renders += 1;
        return <span>{loc.value.pathname}</span>;
      };
    });

    const host = document.createElement('div');
    const unmount = render(<Panel />, host);
    await settle();
    expect(host.textContent).toBe('/a');
    expect(renders).toBe(1);

    await widget.navigate('/b');
    await settle();
    expect(host.textContent).toBe('/b');
    expect(renders).toBe(2);

    unmount();
    await widget.navigate('/a');
    await settle();
    expect(renders).toBe(2);
  });

  it('late-mounted Link and NavLink work inside a standalone isolated RouterProvider and track the isolated router when a main RouterProvider coexists', async () => {
    // 1. Standalone isolated RouterProvider (no non-isolated provider mounted)
    let openStandalone!: () => void;
    const StandaloneRoot = mount(renew => {
      let open = false;
      openStandalone = () => {
        open = true;
        renew();
      };
      return () => (
        <div>
          {open ? (
            <nav>
              <Link id="s-link" to="/two">
                to-two
              </Link>
              <NavLink
                id="s-nav"
                to="/two"
                class={({ isActive }) => (isActive ? 'active' : 'idle')}
              >
                nav-two
              </NavLink>
            </nav>
          ) : null}
          <Outlet />
        </div>
      );
    });

    const standalone = createMemoryRouter(
      [
        {
          path: '/',
          Component: StandaloneRoot,
          children: [
            { path: 'one', Component: mount(() => () => <span>one</span>) },
            { path: 'two', Component: mount(() => () => <span>two</span>) },
          ],
        },
      ],
      { initialEntries: ['/one'] }
    );
    await standalone.ready();
    const standaloneHost = document.createElement('div');
    const unmountStandalone = render(
      <RouterProvider router={standalone} isolated />,
      standaloneHost
    );
    cleanups.push(() => {
      unmountStandalone();
      standalone.dispose();
    });
    await settle();

    openStandalone();
    await settle();
    const sLink = standaloneHost.querySelector('#s-link') as HTMLAnchorElement;
    const sNav = standaloneHost.querySelector('#s-nav') as HTMLAnchorElement;
    expect(sLink).not.toBeNull();
    expect(sLink.getAttribute('href')).toBe('/two');
    expect(sNav.className).toBe('idle');
    expect(sNav.getAttribute('aria-current')).toBeNull();

    sLink.dispatchEvent(
      new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
    );
    await settle();
    expect(standalone.state.location.pathname).toBe('/two');
    expect(sNav.className).toBe('active');
    expect(sNav.getAttribute('aria-current')).toBe('page');

    // 2. Coexisting main + isolated RouterProvider: late NavLink inside isolated subscribes to isolated, not main
    const main = createMemoryRouter(
      [
        { path: '/a', Component: mount(() => () => <span>main-a</span>) },
        { path: '/b', Component: mount(() => () => <span>main-b</span>) },
      ],
      { initialEntries: ['/a'] }
    );
    let openWidget!: () => void;
    const WidgetRoot = mount(renew => {
      let open = false;
      openWidget = () => {
        open = true;
        renew();
      };
      return () => (
        <div>
          {open ? (
            <NavLink
              id="w-nav"
              to="/b"
              class={({ isActive }) => (isActive ? 'w-active' : 'w-idle')}
            >
              widget-b
            </NavLink>
          ) : null}
          <Outlet />
        </div>
      );
    });
    const widget = createMemoryRouter(
      [
        {
          path: '/',
          Component: WidgetRoot,
          children: [
            { path: 'a', Component: mount(() => () => <span>w-a</span>) },
            { path: 'b', Component: mount(() => () => <span>w-b</span>) },
          ],
        },
      ],
      { initialEntries: ['/a'] }
    );
    await Promise.all([main.ready(), widget.ready()]);
    const mainHost = document.createElement('div');
    const widgetHost = document.createElement('div');
    const unmountMain = render(<RouterProvider router={main} />, mainHost);
    const unmountWidget = render(
      <RouterProvider router={widget} isolated />,
      widgetHost
    );
    cleanups.push(() => {
      unmountWidget();
      unmountMain();
      widget.dispose();
      main.dispose();
    });
    await settle();

    openWidget();
    await settle();
    const wNav = widgetHost.querySelector('#w-nav') as HTMLAnchorElement;
    expect(wNav.className).toBe('w-idle');

    // Moving main to /b must NOT mark widget's NavLink active
    await main.navigate('/b');
    await settle();
    expect(wNav.className).toBe('w-idle');
    expect(wNav.getAttribute('aria-current')).toBeNull();

    // Moving widget to /b marks widget's NavLink active
    await widget.navigate('/b');
    await settle();
    expect(wNav.className).toBe('w-active');
    expect(wNav.getAttribute('aria-current')).toBe('page');
  });
});
