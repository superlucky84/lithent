import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, mount, nextTick, render } from 'lithent';
import { renderToString } from 'lithent/ssr';
import {
  Form,
  Link,
  Outlet,
  RouterProvider,
  createMemoryRouter,
  createRouter,
  createRouterHooks,
  data,
  useBlocker,
  useFetcher,
  useLocation,
} from '../index';
import type {
  Blocker,
  BlockerFunctionArgs,
  History,
  Location,
  RouteErrorBoundaryProps,
  RouteObject,
  RouteProps,
  ShouldRevalidateFunctionArgs,
} from '../index';
import { createLocation } from '../history';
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

describe('shouldRevalidate (#162)', () => {
  it('opts out of query/same-URL revalidation and opts into parent revalidation (bypassing staleTime)', async () => {
    let rootLoads = 0;
    let itemLoads = 0;
    const seenArgs: ShouldRevalidateFunctionArgs[] = [];

    const Root = mount<RouteProps<() => { n: number }>>(() => p => (
      <div id="root">
        <span id="root-n">{p.loaderData.n}</span>
        <Outlet />
      </div>
    ));

    const Item = mount<RouteProps<() => { id: string; n: number }>>(() => p => (
      <span id="item">
        {p.loaderData.id}:{p.loaderData.n}
      </span>
    ));

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          staleTime: 60_000,
          loader: () => ({ n: ++rootLoads }),
          shouldRevalidate(args) {
            seenArgs.push(args);
            // Opt-in when child :id param changes, even though default is false
            if (args.currentParams.id !== args.nextParams.id) return true;
            // Opt-out on pure search changes
            if (args.currentUrl.pathname === args.nextUrl.pathname)
              return false;
            return args.defaultShouldRevalidate;
          },
          Component: Root,
          children: [
            {
              id: 'item',
              path: 'items/:id',
              loader: ({ params }) => ({ id: params.id!, n: ++itemLoads }),
              shouldRevalidate({ currentUrl, nextUrl }) {
                return (
                  currentUrl.pathname !== nextUrl.pathname ||
                  nextUrl.searchParams.get('force') === '1'
                );
              },
              Component: Item,
            },
          ],
        },
      ],
      { initialEntries: ['/items/1'] }
    );
    cleanups.push(() => router.dispose());
    await router.ready();

    const { host } = mountInto(<RouterProvider router={router} />);
    await flush();
    expect(host.querySelector('#root-n')!.textContent).toBe('1');
    expect(host.querySelector('#item')!.textContent).toBe('1:1');

    // Search change: both routes opt out of revalidation
    await router.navigate('/items/1?tab=details');
    await flush();
    expect(rootLoads).toBe(1);
    expect(itemLoads).toBe(1);
    expect(seenArgs[seenArgs.length - 1].defaultShouldRevalidate).toBe(true);

    // Search change with force=1: item opts in, root stays opted out
    await router.navigate('/items/1?force=1');
    await flush();
    expect(rootLoads).toBe(1);
    expect(itemLoads).toBe(2);

    // Child param changes /items/1?force=1 -> /items/2 (search cleared -> defaultShould true,
    // so root serves its fresh staleTime cache for "/" + "")
    await router.navigate('/items/2');
    await flush();
    expect(rootLoads).toBe(1);
    expect(itemLoads).toBe(3);

    // Child param changes /items/2 -> /items/3 with NO search change:
    // root's defaultShouldRevalidate is false, yet root opts in AND bypasses 60s staleTime
    await router.navigate('/items/3');
    await flush();
    expect(seenArgs[seenArgs.length - 1].defaultShouldRevalidate).toBe(false);
    expect(seenArgs[seenArgs.length - 1].currentParams).toEqual({ id: '2' });
    expect(seenArgs[seenArgs.length - 1].nextParams).toEqual({ id: '3' });
    expect(rootLoads).toBe(2);
    expect(itemLoads).toBe(4);
    expect(host.querySelector('#root-n')!.textContent).toBe('2');
    expect(host.querySelector('#item')!.textContent).toBe('3:4');
  });

  it('passes action & fetcher submission metadata and lets routes opt out of post-action revalidation', async () => {
    let rootLoads = 0;
    let pageLoads = 0;
    const rootArgs: ShouldRevalidateFunctionArgs[] = [];
    let activeFetcher!: ReturnType<typeof useFetcher<{ saved: boolean }>>;

    const Root = mount<RouteProps<() => { n: number }>>(() => p => (
      <div>
        <span id="root-n">{p.loaderData.n}</span>
        <Outlet />
      </div>
    ));

    const Page = mount<RouteProps<() => { n: number }>>(() => {
      activeFetcher = useFetcher<{ saved: boolean }>();
      return p => (
        <div>
          <span id="page-n">{p.loaderData.n}</span>
          <Form method="post" id="main-form">
            <input name="title" value="hello" />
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
          loader: () => ({ n: ++rootLoads }),
          shouldRevalidate(args) {
            rootArgs.push(args);
            // Skip root reload when action succeeded with 201
            if (args.actionStatus === 201) return false;
            return args.defaultShouldRevalidate;
          },
          Component: Root,
          children: [
            {
              id: 'page',
              index: true,
              loader: () => ({ n: ++pageLoads }),
              action: async ({ request }) => {
                const fd = await request.formData();
                return data({ ok: true, title: fd.get('title') }, 201);
              },
              Component: Page,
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
    expect(rootLoads).toBe(1);
    expect(pageLoads).toBe(1);

    // 1. Submit <Form> POST -> action returns 201; root opts out, page revalidates
    const form = host.querySelector('#main-form') as HTMLFormElement;
    form.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    await flush();

    expect(rootLoads).toBe(1);
    expect(pageLoads).toBe(2);
    const lastFormArgs = rootArgs[rootArgs.length - 1];
    expect(lastFormArgs.formMethod).toBe('POST');
    expect(lastFormArgs.formAction).toBe('/?index');
    expect(lastFormArgs.actionStatus).toBe(201);
    expect(lastFormArgs.actionResult).toEqual({ ok: true, title: 'hello' });
    expect(lastFormArgs.defaultShouldRevalidate).toBe(true);

    // 2. Submit via fetcher POST -> shouldRevalidate also sees actionResult/status
    await activeFetcher.submit({ title: 'via-fetcher' }, { method: 'post' });
    await flush();

    expect(rootLoads).toBe(1);
    expect(pageLoads).toBe(3);
    const lastFetcherArgs = rootArgs[rootArgs.length - 1];
    expect(lastFetcherArgs.formMethod).toBe('POST');
    expect(lastFetcherArgs.actionStatus).toBe(201);
    expect(lastFetcherArgs.actionResult).toEqual({
      ok: true,
      title: 'via-fetcher',
    });

    // 3. Explicit router.invalidate() ALWAYS revalidates even when shouldRevalidate returns false
    await router.invalidate();
    await flush();
    expect(rootLoads).toBe(2);
    expect(pageLoads).toBe(4);
  });

  it('always runs loaders for newly matched routes and catches thrown shouldRevalidate errors in ErrorBoundary', async () => {
    let secondLoads = 0;

    const Err = mount<RouteErrorBoundaryProps>(() => p => (
      <div id="err">{(p.error as Error).message}</div>
    ));

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          ErrorBoundary: Err,
          Component: mount(() => () => <Outlet />),
          children: [
            {
              id: 'first',
              index: true,
              loader: () => 'first',
              shouldRevalidate: () => {
                throw new Error('shouldRevalidate boom');
              },
              Component: mount(() => () => <span>first</span>),
            },
            {
              id: 'second',
              path: 'second',
              loader: () => ++secondLoads,
              shouldRevalidate: () => false,
              Component: mount<RouteProps<() => number>>(() => p => (
                <span id="second">{p.loaderData}</span>
              )),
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

    // Navigating to 'second' for the first time runs its loader despite shouldRevalidate: () => false
    await router.navigate('/second');
    await flush();
    expect(secondLoads).toBe(1);
    expect(host.querySelector('#second')!.textContent).toBe('1');

    // Navigating back to '/' then triggering query change throws in shouldRevalidate -> ErrorBoundary
    await router.navigate('/');
    await flush();
    await router.navigate('/?x=1');
    await flush();
    expect(host.querySelector('#err')!.textContent).toBe(
      'shouldRevalidate boom'
    );
  });
});

describe('useBlocker (#162)', () => {
  it('blocks Link, navigate, and GET Form; supports reset() and proceed() with proceeding state', async () => {
    let isDirty = true;
    const seenArgs: BlockerFunctionArgs[] = [];
    let releaseLoader!: () => void;
    let blockerRef!: Blocker;

    const Editor = mount(() => {
      blockerRef = useBlocker(args => {
        seenArgs.push(args);
        return (
          isDirty &&
          args.currentLocation.pathname !== args.nextLocation.pathname
        );
      });
      return () => (
        <div>
          <span id="state">{blockerRef.state}</span>
          <span id="next">{blockerRef.location?.pathname ?? ''}</span>
          <Link to="/other" id="go-other">
            Other
          </Link>
          <Form method="get" action="/search" id="search-form">
            <input name="q" value="lithent" />
            <button type="submit">Go</button>
          </Form>
        </div>
      );
    });

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          Component: mount(() => () => <Outlet />),
          children: [
            { id: 'edit', index: true, Component: Editor },
            {
              id: 'other',
              path: 'other',
              loader: () =>
                new Promise<string>(resolve => {
                  releaseLoader = () => resolve('loaded-other');
                }),
              Component: mount<RouteProps<() => string>>(() => p => (
                <span id="other">{p.loaderData}</span>
              )),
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
      ],
      { initialEntries: ['/'] }
    );
    cleanups.push(() => router.dispose());
    await router.ready();

    const { host } = mountInto(<RouterProvider router={router} />);
    await flush();
    expect(host.querySelector('#state')!.textContent).toBe('unblocked');

    // 1. Clicking <Link> is blocked
    const link = host.querySelector('#go-other') as HTMLAnchorElement;
    link.click();
    await flush();
    expect(blockerRef.state).toBe('blocked');
    expect(host.querySelector('#state')!.textContent).toBe('blocked');
    expect(host.querySelector('#next')!.textContent).toBe('/other');
    expect(router.state.location.pathname).toBe('/');
    expect(seenArgs[seenArgs.length - 1].historyAction).toBe('PUSH');

    // 2. reset() unblocks and stays on current page
    blockerRef.reset();
    await flush();
    expect(blockerRef.state).toBe('unblocked');
    expect(host.querySelector('#state')!.textContent).toBe('unblocked');
    expect(router.state.location.pathname).toBe('/');

    // 3. GET <Form> is blocked, then proceed() commits it
    const form = host.querySelector('#search-form') as HTMLFormElement;
    form.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    await flush();
    expect(blockerRef.state).toBe('blocked');
    expect(blockerRef.location?.pathname).toBe('/search');
    expect(blockerRef.location?.search).toBe('?q=lithent');

    blockerRef.proceed();
    await flush();
    expect(router.state.location.pathname).toBe('/search');
    expect(host.querySelector('#search')!.textContent).toBe('?q=lithent');

    // 4. Navigate back to editor and test async loader 'proceeding' state
    isDirty = false;
    await router.navigate('/');
    await flush();
    isDirty = true;

    void router.navigate('/other');
    await flush();
    expect(blockerRef.state).toBe('blocked');

    blockerRef.proceed();
    await flush();
    expect(blockerRef.state).toBe('proceeding');
    expect(host.querySelector('#state')!.textContent).toBe('proceeding');

    releaseLoader();
    await flush();
    expect(router.state.location.pathname).toBe('/other');
    expect(host.querySelector('#other')!.textContent).toBe('loaded-other');
  });

  it('blocks POP back and forward, restores history cleanly on reset(), and navigates on proceed()', async () => {
    let blockerRef!: Blocker;

    const Middle = mount(() => {
      blockerRef = useBlocker(true);
      return () => (
        <div id="mid">
          {blockerRef.state}:{blockerRef.location?.pathname ?? ''}
        </div>
      );
    });

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          Component: mount(() => () => <Outlet />),
          children: [
            {
              id: 'a',
              path: 'a',
              Component: mount(() => () => <div id="page">A</div>),
            },
            { id: 'b', path: 'b', Component: Middle },
            {
              id: 'c',
              path: 'c',
              Component: mount(() => () => <div id="page">C</div>),
            },
          ],
        },
      ],
      { initialEntries: ['/a', '/b', '/c'], initialIndex: 1 }
    );
    cleanups.push(() => router.dispose());
    await router.ready();

    const { host } = mountInto(<RouterProvider router={router} />);
    await flush();
    expect(host.querySelector('#mid')!.textContent).toBe('unblocked:');

    // 1. Back (POP to /a) is blocked and history index is restored to /b
    await router.navigate(-1);
    await flush();
    expect(blockerRef.state).toBe('blocked');
    expect(blockerRef.location?.pathname).toBe('/a');
    expect(router.state.location.pathname).toBe('/b');

    // 2. reset() leaves history cleanly at /b so Forward (POP to /c) works next
    blockerRef.reset();
    await flush();
    expect(blockerRef.state).toBe('unblocked');
    expect(router.state.location.pathname).toBe('/b');

    // 3. Forward (POP to /c) is blocked, then proceed() moves history to /c
    await router.navigate(1);
    await flush();
    expect(blockerRef.state).toBe('blocked');
    expect(blockerRef.location?.pathname).toBe('/c');
    expect(router.state.location.pathname).toBe('/b');

    blockerRef.proceed();
    await flush();
    expect(router.state.location.pathname).toBe('/c');
    expect(host.querySelector('#page')!.textContent).toBe('C');

    // 4. Going back from /c lands on /b (proving history stack was not corrupted)
    await router.navigate(-1);
    await flush();
    expect(router.state.location.pathname).toBe('/b');

    // 5. Block Back to /a again and proceed() -> actually moves to /a
    await router.navigate(-1);
    await flush();
    expect(blockerRef.state).toBe('blocked');
    expect(blockerRef.location?.pathname).toBe('/a');

    blockerRef.proceed();
    await flush();
    expect(router.state.location.pathname).toBe('/a');
    expect(host.querySelector('#page')!.textContent).toBe('A');
  });

  it('supports multiple blockers, unmount cleanup, dispose(), createRouterHooks, basename, and SSR', async () => {
    let b1!: Blocker;
    let b2!: Blocker;
    let showChild = true;
    let toggleChild!: () => void;

    const ChildBlocker = mount(() => {
      b2 = useBlocker(true);
      return () => <span id="b2">{b2.state}</span>;
    });

    const Page = mount(renew => {
      b1 = useBlocker(false);
      toggleChild = () => {
        showChild = !showChild;
        renew();
      };
      return () => (
        <div>
          <span id="b1">{b1.state}</span>
          {showChild ? <ChildBlocker /> : null}
        </div>
      );
    });

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          Component: mount(() => () => <Outlet />),
          children: [
            { id: 'home', index: true, Component: Page },
            {
              id: 'next',
              path: 'next',
              Component: mount(() => () => <span id="next">NEXT</span>),
            },
          ],
        },
      ],
      { initialEntries: ['/app/'], basename: '/app' }
    );
    cleanups.push(() => router.dispose());
    await router.ready();

    const { host } = mountInto(<RouterProvider router={router} />);
    await flush();

    // Only matching blocker (b2) becomes blocked; non-matching (b1) stays unblocked
    await router.navigate('/next');
    await flush();
    expect(b1.state).toBe('unblocked');
    expect(b2.state).toBe('blocked');
    expect(host.querySelector('#b1')!.textContent).toBe('unblocked');
    expect(host.querySelector('#b2')!.textContent).toBe('blocked');
    // Basename is stripped in blocker.location
    expect(b2.location?.pathname).toBe('/next');

    // Unmounting ChildBlocker automatically clears its blocker so navigation works
    toggleChild();
    await flush();
    await router.navigate('/next');
    await flush();
    expect(router.state.location.pathname).toBe('/app/next');

    // createRouterHooks(isolatedRouter).useBlocker works independently
    const isoRouter = createMemoryRouter(
      [
        { id: 'a', path: '/', Component: mount(() => () => <span>A</span>) },
        { id: 'b', path: '/b', Component: mount(() => () => <span>B</span>) },
      ],
      { initialEntries: ['/'] }
    );
    cleanups.push(() => isoRouter.dispose());
    await isoRouter.ready();

    const hooks = createRouterHooks(isoRouter);
    let isoBlocker!: Blocker;
    const IsoWidget = mount(() => {
      isoBlocker = hooks.useBlocker(true);
      return () => <span id="iso-state">{isoBlocker.state}</span>;
    });

    const { host: isoHost } = mountInto(
      <div>
        <RouterProvider router={isoRouter} isolated />
        <IsoWidget />
      </div>
    );
    await flush();

    await isoRouter.navigate('/b');
    await flush();
    expect(isoBlocker.state).toBe('blocked');
    expect(isoHost.querySelector('#iso-state')!.textContent).toBe('blocked');
    expect(isoRouter.state.location.pathname).toBe('/');

    isoBlocker.proceed();
    await flush();
    expect(isoRouter.state.location.pathname).toBe('/b');

    // dispose() clears blocker without throwing
    const disposeSpy = vi.fn();
    isoRouter.subscribe(disposeSpy);
    isoRouter.dispose();
    expect(disposeSpy).not.toHaveBeenCalled();

    // SSR renders inert unblocked state without throwing
    const ssrRoutes: RouteObject[] = [
      {
        id: 'ssr-root',
        path: '/',
        Component: mount(() => {
          const b = useBlocker(true);
          return () => <div id="ssr-blocker">{b.state}</div>;
        }),
      },
    ];
    const handler = createStaticHandler(ssrRoutes);
    const context = await handler.query(new Request('http://localhost/'));
    if (context instanceof Response) throw new Error('unexpected redirect');
    const html = renderToString(<StaticRouterProvider context={context} />);
    expect(html).toContain('<div id="ssr-blocker">unblocked</div>');
  });

  it('tracks browser-like history indices accurately across Back -> Push -> Back (W-2)', async () => {
    const entries: Location[] = [createLocation('/a', null, 'k-a')];
    let index = 0;
    const listeners = new Set<(loc: Location) => void>();
    const goCalls: number[] = [];

    // Custom History not registered in memoryHistoryIndex (mimics createBrowserHistory)
    const browserLikeHistory: History = {
      get location() {
        return entries[index];
      },
      origin: 'http://localhost',
      push(location) {
        entries.splice(++index, entries.length, location);
      },
      replace(location) {
        entries[index] = location;
      },
      go(delta) {
        goCalls.push(delta);
        const next = index + delta;
        // Real window.history.go() is a silent no-op when out of bounds.
        if (next < 0 || next >= entries.length) return;
        if (next === index) return;
        index = next;
        listeners.forEach(fn => fn(entries[index]));
      },
      listen(listener) {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };

    let shouldBlock = false;
    let blockerRef!: Blocker;

    const router = createRouter({
      history: browserLikeHistory,
      routes: [
        {
          id: 'root',
          path: '/',
          Component: mount(() => {
            blockerRef = useBlocker(() => shouldBlock);
            return () => <Outlet />;
          }),
          children: [
            {
              id: 'a',
              path: 'a',
              Component: mount(() => () => <span>A</span>),
            },
            {
              id: 'b',
              path: 'b',
              Component: mount(() => () => <span>B</span>),
            },
            {
              id: 'c',
              path: 'c',
              Component: mount(() => () => <span>C</span>),
            },
            {
              id: 'd',
              path: 'd',
              Component: mount(() => () => <span>D</span>),
            },
          ],
        },
      ],
    });
    cleanups.push(() => router.dispose());
    await router.ready();

    mountInto(<RouterProvider router={router} />);
    await flush();

    // /a(0) -> /b(1) -> /c(2) -> Back(/b, 1) -> Push(/d, 2)
    await router.navigate('/b');
    await router.navigate('/c');
    browserLikeHistory.go(-1);
    await flush();
    expect(router.state.location.pathname).toBe('/b');

    await router.navigate('/d');
    await flush();
    expect(router.state.location.pathname).toBe('/d');
    expect(index).toBe(2);

    // Block Back from /d(2) to /b(1): delta must be +1 (not +2!)
    shouldBlock = true;
    goCalls.length = 0;
    browserLikeHistory.go(-1);
    await flush();

    expect(blockerRef.state).toBe('blocked');
    expect(blockerRef.location?.pathname).toBe('/b');
    expect(goCalls).toEqual([-1, 1]);
    expect(index).toBe(2);
    expect(router.state.location.pathname).toBe('/d');

    // reset() keeps history cleanly on /d
    blockerRef.reset();
    await flush();
    expect(blockerRef.state).toBe('unblocked');
    expect(index).toBe(2);

    // Trigger Back again and proceed(): must navigate cleanly to /b(1)
    goCalls.length = 0;
    browserLikeHistory.go(-1);
    await flush();
    expect(blockerRef.state).toBe('blocked');
    blockerRef.proceed();
    await flush();

    expect(goCalls).toEqual([-1, 1, -1]);
    expect(index).toBe(1);
    expect(router.state.location.pathname).toBe('/b');
    expect(blockerRef.state).toBe('unblocked');

    // W-3: pre-mount unknown history entry (start at /b with /a already behind before useBlocker mounts)
    const preEntries: Location[] = [
      createLocation('/a', null, 'pre-a'),
      createLocation('/b', null, 'pre-b'),
    ];
    let preIdx = 1;
    const preListeners = new Set<(loc: Location) => void>();
    const preGoCalls: number[] = [];
    const preHistory: History = {
      get location() {
        return preEntries[preIdx];
      },
      origin: 'http://localhost',
      push(location) {
        preEntries.splice(++preIdx, preEntries.length, location);
      },
      replace(location) {
        preEntries[preIdx] = location;
      },
      go(delta) {
        preGoCalls.push(delta);
        const next = preIdx + delta;
        if (next < 0 || next >= preEntries.length || next === preIdx) return;
        preIdx = next;
        preListeners.forEach(fn => fn(preEntries[preIdx]));
      },
      listen(listener) {
        preListeners.add(listener);
        return () => preListeners.delete(listener);
      },
    };
    let preBlock = false;
    let preBlocker!: Blocker;
    const preRouter = createRouter({
      history: preHistory,
      routes: [
        {
          id: 'root',
          path: '/',
          Component: mount(() => {
            preBlocker = useBlocker(() => preBlock);
            return () => <Outlet />;
          }),
          children: [
            {
              id: 'a',
              path: 'a',
              Component: mount(() => () => <span>A</span>),
            },
            {
              id: 'b',
              path: 'b',
              Component: mount(() => () => <span>B</span>),
            },
          ],
        },
      ],
    });
    cleanups.push(() => preRouter.dispose());
    await preRouter.ready();
    mountInto(<RouterProvider router={preRouter} isolated />);
    await flush();

    // Unblocked Back to pre-mount unknown key 'pre-a'
    preHistory.go(-1);
    await flush();
    expect(preRouter.state.location.pathname).toBe('/a');
    expect(preIdx).toBe(0);

    // Block Forward back to 'pre-b': must restore index back to 0 (/a) with delta -1
    preBlock = true;
    preGoCalls.length = 0;
    preHistory.go(1);
    await flush();
    expect(preBlocker.state).toBe('blocked');
    expect(preBlocker.location?.pathname).toBe('/b');
    expect(preGoCalls).toEqual([1, -1]);
    expect(preIdx).toBe(0);
    expect(preRouter.state.location.pathname).toBe('/a');

    preBlocker.proceed();
    await flush();
    expect(preIdx).toBe(1);
    expect(preRouter.state.location.pathname).toBe('/b');
  });
});
