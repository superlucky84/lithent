import { afterEach, describe, expect, it } from 'vitest';
import { h, mount, nextTick, render } from 'lithent';
import { renderToString } from 'lithent/ssr';
import {
  Outlet,
  RouterProvider,
  createMemoryRouter,
  createRouterHooks,
  data,
  isRouteErrorResponse,
  redirect,
  useFetcher,
  useFetchers,
  useNavigation,
} from '../index';
import type {
  Fetcher,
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

const deferred = <T,>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('useFetcher, useFetchers and <fetcher.Form> (#160, DC-36)', () => {
  it('loads data with fetcher.load() and GET fetcher.submit without changing URL', async () => {
    let loadCalls = 0;
    let fetcherRef!: Fetcher<{ items: string[]; query: string }>;
    const states: string[] = [];

    const SearchRoute = mount(() => () => null);
    const Home = mount(() => {
      const fetcher = useFetcher<{ items: string[]; query: string }>();
      const nav = useNavigation();
      fetcherRef = fetcher;
      return () => {
        states.push(`${fetcher.state}:${nav.value.state}`);
        return (
          <div>
            <p class="state">{fetcher.state}</p>
            <p class="method">{fetcher.formMethod || ''}</p>
            <p class="data">
              {fetcher.data
                ? `${fetcher.data.query}:${fetcher.data.items.join(',')}`
                : 'empty'}
            </p>
            <fetcher.Form method="get" action="/api/search">
              <input name="q" value="pasta" />
              <button type="submit">Search</button>
            </fetcher.Form>
          </div>
        );
      };
    });

    const gate = deferred<{ items: string[]; query: string }>();
    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          Component: Home,
        },
        {
          id: 'search',
          path: '/api/search',
          validateSearch: raw => ({ q: String(raw.q || '') }),
          loader: async ({ search }) => {
            loadCalls += 1;
            const s = search as unknown as { q: string };
            if (s.q === 'slow') return gate.promise;
            return { query: s.q, items: [`hit-${s.q}`] };
          },
          Component: SearchRoute,
        },
      ],
      { initialEntries: ['/'] }
    );
    cleanups.push(() => router.dispose());
    await router.ready();

    const { host } = mountInto(<RouterProvider router={router} />);
    await flush();
    expect(host.querySelector('.data')?.textContent).toBe('empty');

    // Submit GET <fetcher.Form>
    const form = host.querySelector('form')!;
    form.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    await flush();
    expect(loadCalls).toBe(1);
    expect(router.state.location.pathname).toBe('/');
    expect(host.querySelector('.state')?.textContent).toBe('idle');
    expect(host.querySelector('.data')?.textContent).toBe('pasta:hit-pasta');

    // fetcher.load() stays in loading until resolved, without touching URL/navigation
    const pending = fetcherRef.load('/api/search?q=slow');
    await flush();
    expect(fetcherRef.state).toBe('loading');
    expect(router.state.navigation.state).toBe('idle');
    expect(router.state.location.pathname).toBe('/');
    // Previous data preserved while loading
    expect(fetcherRef.data?.query).toBe('pasta');

    gate.resolve({ query: 'slow', items: ['a', 'b'] });
    await pending;
    await flush();
    expect(fetcherRef.state).toBe('idle');
    expect(fetcherRef.data).toEqual({ query: 'slow', items: ['a', 'b'] });
    expect(router.state.location.pathname).toBe('/');
  });

  it('runs POST/PUT/DELETE mutations, preserves form DOM, invalidates staleTime cache, and revalidates active loaders', async () => {
    let count = 1;
    let loaderRuns = 0;
    const actionGate = deferred<{ saved: number; method: string }>();
    const loaderGate = deferred<{ count: number }>();
    const transitions: string[] = [];
    let observedMethodDuringLoading: string | undefined;
    let observedDataDuringLoading: unknown;

    const Page = mount<RouteProps<() => { count: number }>>((_renew, props) => {
      const fetcher = useFetcher<{ saved: number; method: string }>();
      const nav = useNavigation();
      return () => {
        transitions.push(
          `${fetcher.state}|nav:${nav.value.state}|data:${fetcher.data?.saved ?? 'none'}`
        );
        if (fetcher.state === 'loading') {
          observedMethodDuringLoading = fetcher.formMethod;
          observedDataDuringLoading = fetcher.data;
        }
        return (
          <div>
            <span class="count">{props.loaderData.count}</span>
            <span class="fstate">{fetcher.state}</span>
            <span class="fdata">{fetcher.data?.saved ?? ''}</span>
            <fetcher.Form method="post" action="/items">
              <input name="delta" value="5" />
              <button type="submit" name="intent" value="inc">
                Inc
              </button>
              <button
                type="submit"
                class="del"
                formmethod="delete"
                name="intent"
                value="del"
              >
                Del
              </button>
            </fetcher.Form>
          </div>
        );
      };
    });

    let summaryRuns = 0;
    const Summary = mount<RouteProps<() => { summaryCount: number }>>(
      (_renew, props) => () => (
        <span class="summary">{props.loaderData.summaryCount}</span>
      )
    );

    const router = createMemoryRouter(
      [
        {
          id: 'summary',
          path: '/summary',
          staleTime: 60_000,
          loader: () => {
            summaryRuns += 1;
            return { summaryCount: count };
          },
          Component: Summary,
        },
        {
          id: 'items',
          path: '/items',
          staleTime: 60_000,
          loader: async () => {
            loaderRuns += 1;
            if (loaderRuns === 2) return loaderGate.promise;
            return { count };
          },
          action: async ({ request }) => {
            const fd = await request.formData();
            const method = request.method;
            if (method === 'DELETE') {
              count = 0;
              return { saved: count, method };
            }
            const res = await actionGate.promise;
            count += Number(fd.get('delta') || 0);
            return { saved: count, method: res.method };
          },
          Component: Page,
        },
      ],
      { initialEntries: ['/summary'] }
    );
    cleanups.push(() => router.dispose());
    await router.ready();

    const { host } = mountInto(<RouterProvider router={router} />);
    await flush();
    expect(summaryRuns).toBe(1);
    expect(host.querySelector('.summary')?.textContent).toBe('1');

    // Navigate to /items (leaving /summary cached off-screen with staleTime 60s)
    await router.navigate('/items');
    await flush();
    expect(loaderRuns).toBe(1);
    expect(host.querySelector('.count')?.textContent).toBe('1');

    const formEl = host.querySelector('form')!;
    formEl.dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true })
    );
    await flush();

    // Submitting: navigation stays idle, URL unchanged, form DOM identity preserved
    expect(host.querySelector('.fstate')?.textContent).toBe('submitting');
    expect(router.state.navigation.state).toBe('idle');
    expect(host.querySelector('form')).toBe(formEl);

    // Finish action -> fetcher moves to loading with data while loader revalidates
    actionGate.resolve({ saved: 6, method: 'POST' });
    await flush();
    expect(host.querySelector('.fstate')?.textContent).toBe('loading');
    expect(observedMethodDuringLoading).toBe('POST');
    expect(observedDataDuringLoading).toEqual({ saved: 6, method: 'POST' });
    expect(loaderRuns).toBe(2); // staleTime cache was invalidated!

    // Finish loader revalidation -> idle, loader count updated, DOM preserved
    loaderGate.resolve({ count: 6 });
    await flush();
    expect(host.querySelector('.fstate')?.textContent).toBe('idle');
    expect(host.querySelector('.count')?.textContent).toBe('6');
    expect(host.querySelector('.fdata')?.textContent).toBe('6');
    expect(host.querySelector('form')).toBe(formEl);
    expect(router.state.location.pathname).toBe('/items');

    // Submitter formmethod="delete" override
    const delBtn = host.querySelector('.del') as HTMLButtonElement;
    const ev = new Event('submit', { bubbles: true, cancelable: true });
    Object.defineProperty(ev, 'submitter', { value: delBtn });
    formEl.dispatchEvent(ev);
    await flush();
    expect(host.querySelector('.count')?.textContent).toBe('0');
    expect(host.querySelector('.fdata')?.textContent).toBe('0');
    expect(loaderRuns).toBe(3);

    // Revisiting off-screen /summary must re-run its loader because fetcher mutation invalidated staleTime cache
    await router.navigate('/summary');
    await flush();
    expect(summaryRuns).toBe(2);
    expect(host.querySelector('.summary')?.textContent).toBe('0');
  });

  it('runs multiple independent fetchers concurrently without aborting each other and tracks them in useFetchers()', async () => {
    const gateA = deferred<{ id: string }>();
    const gateB = deferred<{ id: string }>();
    const signals: Record<string, AbortSignal> = {};
    let fetchA!: Fetcher<{ id: string }>;
    let fetchB!: Fetcher<{ id: string }>;

    const App = mount(() => {
      const a = useFetcher<{ id: string }>();
      const b = useFetcher<{ id: string }>();
      const all = useFetchers();
      fetchA = a;
      fetchB = b;
      return () => (
        <div>
          <span class="a">{`${a.state}:${a.data?.id ?? ''}`}</span>
          <span class="b">{`${b.state}:${b.data?.id ?? ''}`}</span>
          <span class="all">
            {all.value
              .map(f => `${f.state}:${f.formData?.get('item') ?? ''}`)
              .join('|')}
          </span>
        </div>
      );
    });

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          action: async ({ request }) => {
            const fd = await request.formData();
            const item = String(fd.get('item'));
            signals[item] = request.signal;
            return item === 'A' ? gateA.promise : gateB.promise;
          },
          Component: App,
        },
      ],
      { initialEntries: ['/'] }
    );
    cleanups.push(() => router.dispose());
    await router.ready();

    const { host } = mountInto(<RouterProvider router={router} />);
    await flush();
    expect(host.querySelector('.all')?.textContent).toBe('');

    const pA = fetchA.submit({ item: 'A' }, { method: 'post', action: '/' });
    const pB = fetchB.submit({ item: 'B' }, { method: 'post', action: '/' });
    await flush();

    expect(signals.A.aborted).toBe(false);
    expect(signals.B.aborted).toBe(false);
    expect(host.querySelector('.a')?.textContent).toBe('submitting:');
    expect(host.querySelector('.b')?.textContent).toBe('submitting:');
    expect(host.querySelector('.all')?.textContent).toBe(
      'submitting:A|submitting:B'
    );

    gateB.resolve({ id: 'B-done' });
    await pB;
    await flush();
    expect(signals.A.aborted).toBe(false);
    expect(host.querySelector('.a')?.textContent).toBe('submitting:');
    expect(host.querySelector('.b')?.textContent).toBe('idle:B-done');

    gateA.resolve({ id: 'A-done' });
    await pA;
    await flush();
    expect(host.querySelector('.a')?.textContent).toBe('idle:A-done');
    expect(host.querySelector('.b')?.textContent).toBe('idle:B-done');
  });

  it('shares state via keyed fetcher ({ key }), reads accurately on late mount (RQ-17), and only aborts when last subscriber unmounts', async () => {
    const gate = deferred<{ qty: number }>();
    let signalRef: AbortSignal | undefined;
    let triggerA!: () => void;
    let toggleA!: (show: boolean) => void;
    let toggleLate!: (show: boolean) => void;
    let lateFirstRender = '';

    const DriverA = mount(() => {
      const f = useFetcher<{ qty: number }>({ key: 'cart' });
      triggerA = () => {
        f.submit({ qty: '3' }, { method: 'post', action: '/cart' });
      };
      return () => <span class="driver">{f.state}</span>;
    });

    const ObserverB = mount(() => {
      const f = useFetcher<{ qty: number }>({ key: 'cart' });
      return () => (
        <span class="observer">{`${f.state}:${f.data?.qty ?? ''}`}</span>
      );
    });

    const LateC = mount(() => {
      const f = useFetcher<{ qty: number }>({ key: 'cart' });
      let first = true;
      return () => {
        const txt = `${f.state}:${f.formData?.get('qty') ?? ''}:${f.data?.qty ?? ''}`;
        if (first) {
          lateFirstRender = txt;
          first = false;
        }
        return <span class="late">{txt}</span>;
      };
    });

    const Root = mount(renew => {
      let showA = true;
      let showLate = false;
      toggleA = v => {
        showA = v;
        renew();
      };
      toggleLate = v => {
        showLate = v;
        renew();
      };
      return () => (
        <div>
          {showA ? <DriverA /> : null}
          <ObserverB />
          {showLate ? <LateC /> : null}
        </div>
      );
    });

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          Component: Root,
        },
        {
          id: 'cart',
          path: '/cart',
          action: async ({ request }) => {
            signalRef = request.signal;
            return gate.promise;
          },
        },
      ],
      { initialEntries: ['/'] }
    );
    cleanups.push(() => router.dispose());
    await router.ready();

    const { host, unmount } = mountInto(<RouterProvider router={router} />);
    await flush();

    triggerA();
    await flush();
    expect(host.querySelector('.observer')?.textContent).toBe('submitting:');

    // Late-mounted component sees accurate submitting state on its very first render (RQ-17)
    toggleLate(true);
    await flush();
    expect(lateFirstRender).toBe('submitting:3:');

    // Unmounting A while ObserverB & LateC remain mounted does NOT abort
    toggleA(false);
    await flush();
    expect(signalRef?.aborted).toBe(false);

    gate.resolve({ qty: 3 });
    await flush();
    expect(host.querySelector('.observer')?.textContent).toBe('idle:3');
    expect(host.querySelector('.late')?.textContent).toBe('idle::3');

    // Now start another in-flight keyed submit and unmount the entire tree -> aborted
    const gate2 = deferred<{ qty: number }>();
    let signal2: AbortSignal | undefined;
    router.routes[1].action = async ({ request }) => {
      signal2 = request.signal;
      return gate2.promise;
    };
    toggleA(true);
    await flush();
    triggerA();
    await flush();
    expect(signal2?.aborted).toBe(false);
    unmount();
    await flush();
    expect(signal2?.aborted).toBe(true);
  });

  it('aborts superseded request on same fetcher, on component unmount, and on router.dispose()', async () => {
    const signals: AbortSignal[] = [];
    const gates = [deferred<{ n: number }>(), deferred<{ n: number }>()];
    let fetcherRef!: Fetcher<{ n: number }>;

    const Child = mount(() => {
      const f = useFetcher<{ n: number }>();
      fetcherRef = f;
      return () => <span class="val">{f.data?.n ?? ''}</span>;
    });

    let setVisible!: (v: boolean) => void;
    const Root = mount(renew => {
      let visible = true;
      setVisible = v => {
        visible = v;
        renew();
      };
      return () => <div>{visible ? <Child /> : null}</div>;
    });

    let idx = 0;
    const router = createMemoryRouter(
      [
        { id: 'root', path: '/', Component: Root },
        {
          id: 'slow',
          path: '/slow',
          loader: async ({ request }) => {
            const i = idx++;
            signals.push(request.signal);
            return gates[i] ? gates[i].promise : new Promise(() => {});
          },
        },
      ],
      { initialEntries: ['/'] }
    );
    cleanups.push(() => router.dispose());
    await router.ready();

    const { host } = mountInto(<RouterProvider router={router} />);
    await flush();

    // Superseding load on same fetcher aborts first, resolves second
    const p1 = fetcherRef.load('/slow');
    const p2 = fetcherRef.load('/slow');
    await flush();
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);
    gates[1].resolve({ n: 2 });
    await p2;
    await flush();
    expect(host.querySelector('.val')?.textContent).toBe('2');
    // Stale aborted response resolving late must be ignored
    gates[0].resolve({ n: 1 });
    await p1;
    await flush();
    expect(host.querySelector('.val')?.textContent).toBe('2');

    // Unmount aborts in-flight work
    fetcherRef.load('/slow');
    await flush();
    expect(signals[2].aborted).toBe(false);
    setVisible(false);
    await flush();
    expect(signals[2].aborted).toBe(true);

    // Remount and test router.dispose() aborts in-flight work
    setVisible(true);
    await flush();
    fetcherRef.load('/slow');
    await flush();
    expect(signals[3].aborted).toBe(false);
    router.dispose();
    expect(signals[3].aborted).toBe(true);
  });

  it('handles redirects, returned data() non-2xx, and routes thrown/404/405 errors to ErrorBoundary', async () => {
    let fetcherRef!: Fetcher<{ err?: string }>;

    const ErrorBoundary = mount<RouteErrorBoundaryProps>(() => ({ error }) => (
      <p class="err">
        {isRouteErrorResponse(error)
          ? `${error.status}:${error.statusText}`
          : (error as Error).message}
      </p>
    ));

    const Home = mount(() => {
      const f = useFetcher<{ err?: string }>();
      fetcherRef = f;
      return () => <p class="home">{`${f.state}:${f.data?.err ?? 'ok'}`}</p>;
    });

    const Done = mount(() => () => <p class="done">redirected</p>);

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          ErrorBoundary,
          Component: mount(() => () => <Outlet />),
          children: [
            { id: 'home', index: true, Component: Home },
            { id: 'done', path: 'done', Component: Done },
            {
              id: 'redir',
              path: 'go',
              action: () => redirect('/done'),
            },
            {
              id: 'bad',
              path: 'bad',
              action: () => data({ err: 'invalid' }, { status: 400 }),
            },
            {
              id: 'boom',
              path: 'boom',
              action: () => {
                throw new Error('action-exploded');
              },
            },
            {
              id: 'noaction',
              path: 'noaction',
              loader: () => ({ ok: true }),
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

    // Returned data(..., 400) sets fetcher.data without triggering ErrorBoundary
    await fetcherRef.submit({}, { method: 'post', action: '/bad' });
    await flush();
    expect(host.querySelector('.home')?.textContent).toBe('idle:invalid');

    // Redirect navigates the router and resets fetcher to idle
    await fetcherRef.submit({}, { method: 'post', action: '/go' });
    await flush();
    expect(router.state.location.pathname).toBe('/done');
    expect(host.querySelector('.done')?.textContent).toBe('redirected');

    // Back home, then 405 Method Not Allowed routes to ErrorBoundary
    await router.navigate('/');
    await flush();
    await fetcherRef.submit({}, { method: 'post', action: '/noaction' });
    await flush();
    expect(host.querySelector('.err')?.textContent).toBe(
      '405:Method Not Allowed'
    );

    // Back home, then thrown error routes to ErrorBoundary
    await router.navigate('/');
    await flush();
    await fetcherRef.submit({}, { method: 'post', action: '/boom' });
    await flush();
    expect(host.querySelector('.err')?.textContent).toBe('action-exploded');

    // Back home, then 404 routes to ErrorBoundary
    await router.navigate('/');
    await flush();
    await fetcherRef.load('/does-not-exist');
    await flush();
    expect(host.querySelector('.err')?.textContent).toBe('404:Not Found');
  });

  it('works with serverLoaders (?_data= GET/POST), clientLoader/clientAction, and basename', async () => {
    const serverRoutes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        loader: () => ({ likes: serverLikes }),
        Component: mount(() => () => <Outlet />),
        children: [
          {
            id: 'like',
            path: 'api/like',
            loader: () => ({ total: serverLikes }),
            action: async ({ request }) => {
              const fd = await request.formData();
              serverLikes += Number(fd.get('add') || 1);
              return { total: serverLikes };
            },
          },
        ],
      },
    ];
    let serverLikes = 10;
    const handler = createStaticHandler(serverRoutes, { basename: '/app' });
    const mockFetch: typeof fetch = async (input, init) => {
      const req =
        input instanceof Request ? input : new Request(String(input), init);
      const res = await handler.query(req);
      if (res instanceof Response) return res;
      throw new Error('Expected data Response');
    };

    let fetcherRef!: Fetcher<{ total: number; wrapped?: boolean }>;
    const Root = mount<RouteProps<() => { likes: number }>>((_renew, props) => {
      const f = useFetcher<{ total: number; wrapped?: boolean }>();
      fetcherRef = f;
      return () => (
        <div>
          <span class="likes">{props.loaderData.likes}</span>
          <span class="ftotal">
            {f.data ? `${f.data.total}:${!!f.data.wrapped}` : 'none'}
          </span>
          <f.Form method="post" action="/api/like">
            <input name="add" value="2" />
            <button type="submit">Like</button>
          </f.Form>
        </div>
      );
    });

    const clientRoutes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        hasServerLoader: true,
        Component: Root,
        children: [
          {
            id: 'like',
            path: 'api/like',
            hasServerLoader: true,
            hasServerAction: true,
            clientLoader: async ({ serverLoader }) => {
              const res = (await serverLoader()) as { total: number };
              return { ...res, wrapped: true };
            },
            clientAction: async ({ serverAction }) => {
              const res = (await serverAction()) as { total: number };
              return { ...res, wrapped: true };
            },
          },
        ],
      },
    ];

    const router = createMemoryRouter(clientRoutes, {
      basename: '/app',
      initialEntries: ['/app'],
      fetch: mockFetch,
    });
    cleanups.push(() => router.dispose());
    await router.ready();

    const { host } = mountInto(<RouterProvider router={router} />);
    await flush();
    expect(host.querySelector('.likes')?.textContent).toBe('10');
    // Progressive enhancement action attribute includes basename
    expect(host.querySelector('form')?.getAttribute('action')).toBe(
      '/app/api/like'
    );

    // fetcher.load uses clientLoader -> serverLoader (?_data= GET)
    await fetcherRef.load('/api/like');
    await flush();
    expect(host.querySelector('.ftotal')?.textContent).toBe('10:true');

    // <fetcher.Form> POST uses clientAction -> serverAction (?_data= POST) and revalidates root loader
    host
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();
    expect(host.querySelector('.ftotal')?.textContent).toBe('12:true');
    expect(host.querySelector('.likes')?.textContent).toBe('12');
    expect(router.state.location.pathname).toBe('/app');
  });

  it('exposes bound useFetcher / useFetchers on createRouterHooks(router) for isolated multi-router setups', async () => {
    let mainFetchersCount = -1;
    const MainPanel = mount(() => {
      const fs = useFetchers();
      return () => {
        mainFetchersCount = fs.value.length;
        return <span class="main-count">{fs.value.length}</span>;
      };
    });

    const mainRouter = createMemoryRouter(
      [
        {
          id: 'main',
          path: '/',
          Component: mount(() => () => (
            <div>
              <p>main</p>
              <MainPanel />
            </div>
          )),
        },
      ],
      { initialEntries: ['/'] }
    );
    const widgetRouter = createMemoryRouter(
      [
        {
          id: 'w-root',
          path: '/',
          action: async ({ request }) => {
            const fd = await request.formData();
            return { saved: String(fd.get('val')) };
          },
          Component: mount(() => () => <p>widget</p>),
        },
      ],
      { initialEntries: ['/'] }
    );
    cleanups.push(() => {
      mainRouter.dispose();
      widgetRouter.dispose();
    });
    await Promise.all([mainRouter.ready(), widgetRouter.ready()]);

    const widgetHooks = createRouterHooks(widgetRouter);

    const WidgetPanel = mount(() => {
      const fetcher = widgetHooks.useFetcher<{ saved: string }>();
      const all = widgetHooks.useFetchers();
      return () => (
        <div>
          <span class="w-data">{fetcher.data?.saved ?? 'none'}</span>
          <span class="w-count">{all.value.length}</span>
          <fetcher.Form method="post" action="/">
            <input name="val" value="isolated-ok" />
            <button type="submit">Go</button>
          </fetcher.Form>
        </div>
      );
    });

    const { host } = mountInto(
      <div>
        <RouterProvider router={mainRouter} />
        <RouterProvider router={widgetRouter} isolated />
        <WidgetPanel />
      </div>
    );
    await flush();

    host
      .querySelector('form')!
      .dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    await flush();

    expect(host.querySelector('.w-data')?.textContent).toBe('isolated-ok');
    expect(host.querySelector('.w-count')?.textContent).toBe('1');
    expect(mainFetchersCount).toBe(0);
  });

  it('renders cleanly during SSR with <fetcher.Form> and useFetchers()', async () => {
    const Page = mount(() => {
      const fetcher = useFetcher();
      const all = useFetchers();
      return () => (
        <div>
          <span class="ssr-state">{`${fetcher.state}:${all.value.length}`}</span>
          <fetcher.Form method="post" action="/like">
            <button type="submit">Like</button>
          </fetcher.Form>
        </div>
      );
    });

    const routes: RouteObject[] = [{ id: 'root', path: '/', Component: Page }];
    const handler = createStaticHandler(routes);
    const context = await handler.query(new Request('https://ex.test/'));
    expect(context instanceof Response).toBe(false);
    const html = renderToString(
      <StaticRouterProvider context={context as never} />
    );
    expect(html).toContain('idle:0');
    expect(html).toContain('<form');
    expect(html).toContain('method="post"');
    expect(html).toContain('action="/like"');
  });

  it('passes loaderData and actionData to route ErrorBoundary on render error (DC-37)', async () => {
    let shouldThrow = false;
    let triggerError!: () => void;
    let seenBoundary: { loaderData?: unknown; actionData?: unknown } = {};

    const ErrorBoundary = mount<RouteErrorBoundaryProps>(
      () =>
        ({ error, loaderData, actionData }) => {
          seenBoundary = { loaderData, actionData };
          return (
            <p class="eb">{`${(error as Error).message}|${(loaderData as { title: string })?.title}|${(actionData as { ok: boolean })?.ok}`}</p>
          );
        }
    );

    const Page = mount<
      RouteProps<() => { title: string }, never, () => { ok: boolean }>
    >((renew, props) => {
      triggerError = () => {
        shouldThrow = true;
        renew();
      };
      return () => {
        if (shouldThrow) throw new Error('boom-render');
        return (
          <p class="ok">{`${props.loaderData.title}:${props.actionData?.ok ?? ''}`}</p>
        );
      };
    });

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          loader: () => ({ title: 'Hello' }),
          action: () => ({ ok: true }),
          ErrorBoundary,
          Component: Page,
        },
      ],
      { initialEntries: ['/'] }
    );
    cleanups.push(() => router.dispose());
    await router.ready();

    const { host } = mountInto(<RouterProvider router={router} />);
    await flush();
    expect(host.querySelector('.ok')?.textContent).toBe('Hello:');

    // Run a route action so actionData is populated, then trigger a render error
    const { submit } = await import('../index');
    await submit(router, {}, { method: 'post', action: '/' });
    await flush();
    expect(host.querySelector('.ok')?.textContent).toBe('Hello:true');

    triggerError();
    await flush();
    expect(host.querySelector('.eb')?.textContent).toBe(
      'boom-render|Hello|true'
    );
    expect(seenBoundary).toEqual({
      loaderData: { title: 'Hello' },
      actionData: { ok: true },
    });
  });

  it('does not abort an in-flight user navigation when a fetcher mutation finishes and revalidates the destination instead', async () => {
    let version = 1;
    let otherLoads = 0;
    const actionGate = deferred<{ updated: number }>();
    const otherGate = deferred<{ version: number }>();
    let otherAborted = false;
    let fetcherRef!: Fetcher<{ updated: number }>;

    const Layout = mount(() => {
      const f = useFetcher<{ updated: number }>();
      fetcherRef = f;
      return () => (
        <div>
          <span class="fstate">{f.state}</span>
          <Outlet />
        </div>
      );
    });

    const Items = mount(() => () => <p class="page">items</p>);
    const Other = mount<RouteProps<() => { version: number }>>(
      (_renew, props) => () => (
        <p class="other">{`v${props.loaderData.version}`}</p>
      )
    );

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          Component: Layout,
          children: [
            {
              id: 'items',
              path: 'items',
              Component: Items,
              action: async () => {
                const res = await actionGate.promise;
                version = res.updated;
                return res;
              },
            },
            {
              id: 'other',
              path: 'other',
              Component: Other,
              loader: async ({ request }) => {
                otherLoads += 1;
                if (otherLoads === 1) {
                  request.signal.addEventListener('abort', () => {
                    otherAborted = true;
                  });
                  return otherGate.promise;
                }
                return { version };
              },
            },
          ],
        },
      ],
      { initialEntries: ['/items'] }
    );
    cleanups.push(() => router.dispose());
    await router.ready();

    const { host } = mountInto(<RouterProvider router={router} />);
    await flush();

    // Start slow fetcher POST, then user starts navigating to /other
    const submitPromise = fetcherRef.submit(
      {},
      { method: 'post', action: '/items' }
    );
    await flush();
    const navPromise = router.navigate('/other');
    await flush();
    expect(router.state.navigation.state).toBe('loading');

    // Fetcher mutation finishes while /other navigation is still in-flight
    actionGate.resolve({ updated: 2 });
    await flush();
    expect(otherAborted).toBe(false);
    expect(router.state.navigation.state).toBe('loading');

    // /other commits, then fetcher revalidates /other with fresh version 2
    otherGate.resolve({ version: 1 });
    await Promise.all([navPromise, submitPromise]);
    await flush();
    expect(otherAborted).toBe(false);
    expect(router.state.location.pathname).toBe('/other');
    expect(host.querySelector('.other')?.textContent).toBe('v2');
    expect(host.querySelector('.fstate')?.textContent).toBe('idle');
    expect(otherLoads).toBe(2);
  });

  it('keeps fetcher in loading state while a redirect target loads and ignores stale post-unmount calls', async () => {
    const destGate = deferred<{ ok: boolean }>();
    let fetcherRef!: Fetcher<unknown>;
    let setShow!: (v: boolean) => void;
    let loadCalls = 0;

    const Child = mount(() => {
      const f = useFetcher();
      fetcherRef = f;
      return () => <span class="child-state">{f.state}</span>;
    });

    const Root = mount(renew => {
      const all = useFetchers();
      let show = true;
      setShow = v => {
        show = v;
        renew();
      };
      return () => (
        <div>
          <span class="all-len">{all.value.length}</span>
          {show ? <Child /> : null}
          <Outlet />
        </div>
      );
    });

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          Component: Root,
          children: [
            {
              id: 'home',
              index: true,
              Component: mount(() => () => <p>home</p>),
            },
            {
              id: 'redir-load',
              path: 'go-load',
              loader: () => redirect('/dest'),
            },
            {
              id: 'dest',
              path: 'dest',
              loader: () => destGate.promise,
              Component: mount(() => () => <p class="dest">arrived</p>),
            },
            {
              id: 'ping',
              path: 'ping',
              loader: () => {
                loadCalls += 1;
                return { ok: true };
              },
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

    // fetcher.load() redirect stays 'loading' until /dest commits
    const p = fetcherRef.load('/go-load');
    await flush();
    expect(fetcherRef.state).toBe('loading');
    expect(host.querySelector('.child-state')?.textContent).toBe('loading');

    destGate.resolve({ ok: true });
    await p;
    await flush();
    expect(router.state.location.pathname).toBe('/dest');
    expect(fetcherRef.state).toBe('idle');

    // Unmount Child, then call stale fetcherRef.load() -> safe no-op, no orphan in useFetchers()
    setShow(false);
    await flush();
    expect(host.querySelector('.all-len')?.textContent).toBe('0');
    await fetcherRef.load('/ping');
    await flush();
    expect(loadCalls).toBe(0);
    expect(host.querySelector('.all-len')?.textContent).toBe('0');
  });
});
