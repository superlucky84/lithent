import { afterEach, expect, it, vi } from 'vitest';
import { h, mount, nextTick, render } from 'lithent';
import { createMemoryRouter, Link, Outlet, RouterProvider } from '../index';
import type { Router, RouteModule } from '../index';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});
const show = (router: Router) => {
  const host = document.createElement('div');
  const unmount = render(
    <RouterProvider
      router={router}
      isolated
      fallbackElement={<i>provider</i>}
    />,
    host
  );
  cleanups.push(() => {
    unmount();
    router.dispose();
  });
  return host;
};
const Layout = mount((_r, _p, children) => () => <section>{children}</section>);
const Parent = mount(() => () => (
  <main>
    <Outlet />
  </main>
));
const RootWait = mount(() => () => <b>root</b>);
const ChildWait = mount(() => () => <i>child</i>);
const Page = mount(() => () => <p>done</p>);

it.each(['spa', 'hydrate'])(
  'selects the deepest fallback without mounting a pending parent in %s',
  async mode => {
    const ready = Promise.withResolvers<string>();
    const load = Object.assign(() => ready.promise, { hydrate: true });
    const router = createMemoryRouter(
      [
        {
          path: '/',
          id: 'root',
          Layout,
          Component: Parent,
          HydrateFallback: RootWait,
          ...(mode === 'spa' ? { loader: load } : { clientLoader: load }),
          children: [
            {
              index: true,
              id: 'child',
              Component: Page,
              HydrateFallback: ChildWait,
            },
          ],
        },
      ],
      mode === 'spa'
        ? {}
        : { hydrationData: { loaderData: { root: 'ssr' }, errors: null } }
    );
    const host = show(router);
    expect(host.innerHTML).toBe('<section><i>child</i></section>');
    const section = host.firstChild;
    ready.resolve('ok');
    await router.ready();
    await vi.waitFor(() =>
      expect(host.innerHTML).toBe('<section><main><p>done</p></main></section>')
    );
    expect(host.firstChild).toBe(section);
  }
);

it('falls back to the declaring ancestor when no deeper fallback is available', async () => {
  const ready = Promise.withResolvers<string>();
  const router = createMemoryRouter([
    {
      path: '/',
      Layout,
      Component: Parent,
      HydrateFallback: RootWait,
      children: [{ index: true, loader: () => ready.promise, Component: Page }],
    },
  ]);
  const host = show(router);
  expect(host.innerHTML).toBe('<section><b>root</b></section>');
  ready.resolve('ok');
  await router.ready();
  await vi.waitFor(() => expect(host.textContent).toBe('done'));
});

it('keeps the ready shell and switches from provider to lazy fallback before the loader completes', async () => {
  const chunk = Promise.withResolvers<RouteModule>();
  const ready = Promise.withResolvers<string>();
  const again = Promise.withResolvers<string>();
  let first = true;
  const router = createMemoryRouter([
    {
      path: '/',
      Layout,
      Component: Parent,
      children: [{ index: true, lazy: () => chunk.promise }],
    },
  ]);
  const host = show(router);
  expect(host.innerHTML).toBe(
    '<section><main><i>provider</i></main></section>'
  );
  const shell = host.querySelector('main');
  chunk.resolve({
    default: Page,
    HydrateFallback: ChildWait,
    loader: () => (first ? ready.promise : again.promise),
  });
  await vi.waitFor(() => expect(host.textContent).toBe('child'));
  ready.resolve('ok');
  await router.ready();
  await vi.waitFor(() => expect(host.textContent).toBe('done'));
  expect(host.querySelector('main')).toBe(shell);
  first = false;
  const refresh = router.invalidate();
  expect(host.textContent).toBe('done');
  again.resolve('updated');
  await refresh;
});

it('keeps an existing error boundary ahead of an ancestor fallback', async () => {
  const ready = Promise.withResolvers<string>();
  const router = createMemoryRouter(
    [
      {
        path: '/',
        Component: Parent,
        HydrateFallback: RootWait,
        children: [
          {
            index: true,
            id: 'bad',
            clientLoader: Object.assign(() => ready.promise, { hydrate: true }),
            ErrorBoundary: mount(() => () => <p>error</p>),
          },
        ],
      },
    ],
    { hydrationData: { loaderData: {}, errors: { bad: 'error' } } }
  );
  const host = show(router);
  expect(host.textContent).toBe('error');
  ready.resolve('ok');
  await router.ready();
});

it('does not mount pending children through an outlet in a fallback', async () => {
  const ready = Promise.withResolvers<string>();
  const mounted = vi.fn();
  const router = createMemoryRouter([
    {
      path: '/',
      Component: Parent,
      HydrateFallback: mount(() => () => (
        <div>
          waiting
          <Outlet />
        </div>
      )),
      children: [
        {
          index: true,
          loader: () => ready.promise,
          Component: mount(() => {
            mounted();
            return () => <p>done</p>;
          }),
        },
      ],
    },
  ]);
  const host = show(router);
  expect(host.textContent).toBe('waiting');
  expect(mounted).not.toHaveBeenCalled();
  ready.resolve('ok');
  await router.ready();
  await vi.waitFor(() => expect(host.textContent).toBe('done'));
  expect(mounted).toHaveBeenCalledTimes(1);
});

it.each([true, false])(
  'holds a loaderless lazy page during middleware (fallback %s)',
  async own => {
    const started = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const mounted = vi.fn();
    const router = createMemoryRouter([
      {
        path: '/',
        lazy: async () => ({
          HydrateFallback: own ? ChildWait : undefined,
          default: mount(() => {
            mounted();
            return () => <p>done</p>;
          }),
          clientMiddleware: [
            async (_, next) => {
              started.resolve();
              await gate.promise;
              return next();
            },
          ],
        }),
      },
    ]);
    const host = show(router);
    await started.promise;
    await nextTick();
    expect(mounted).not.toHaveBeenCalled();
    await vi.waitFor(() =>
      expect(host.textContent).toBe(own ? 'child' : 'provider')
    );
    gate.resolve();
    await router.ready();
    await vi.waitFor(() => expect(host.textContent).toBe('done'));
  }
);

it('keeps the lazy parent behind its middleware when a child has a loader', async () => {
  const started = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  const mounted = vi.fn();
  const router = createMemoryRouter([
    {
      path: '/',
      lazy: async () => ({
        default: mount(() => {
          mounted();
          return () => (
            <main>
              <Outlet />
            </main>
          );
        }),
        clientMiddleware: [
          async (_, next) => {
            started.resolve();
            await gate.promise;
            return next();
          },
        ],
      }),
      children: [
        {
          index: true,
          loader: () => 1,
          HydrateFallback: ChildWait,
          Component: Page,
        },
      ],
    },
  ]);
  const host = show(router);
  await started.promise;
  await vi.waitFor(() => expect(host.textContent).toBe('child'));
  expect(mounted).not.toHaveBeenCalled();
  gate.resolve();
  await router.ready();
  await vi.waitFor(() => expect(host.textContent).toBe('done'));
});

it('resolves relative links in a deeper fallback from its owner inside a single root layout', async () => {
  const gate = Promise.withResolvers<void>();
  const router = createMemoryRouter(
    [
      {
        path: '/',
        Layout,
        Component: Parent,
        loader: () => gate.promise,
        children: [
          {
            path: 'child',
            HydrateFallback: mount(() => () => <Link to="help">Help</Link>),
            Component: Page,
          },
        ],
      },
    ],
    { initialEntries: ['/child'] }
  );
  const host = show(router);
  expect(host.querySelector('section a')?.getAttribute('href')).toBe(
    '/child/help'
  );
  expect(host.querySelectorAll('section')).toHaveLength(1);
  gate.resolve();
  await router.ready();
  await vi.waitFor(() => expect(host.textContent).toBe('done'));
});

it.each([false, true])(
  'validates lazy parent search before rendering (async %s)',
  async delayed => {
    const gate = Promise.withResolvers<string>();
    const router = createMemoryRouter(
      [
        {
          path: '/',
          lazy: async () => ({
            validateSearch: raw => (delayed ? Promise.resolve(raw) : raw),
            default: mount<{ search: { sort: string } }>(() => props => (
              <main>
                {props.search.sort}
                <Outlet />
              </main>
            )),
          }),
          children: [
            {
              index: true,
              loader: () => gate.promise,
              Component: Page,
              HydrateFallback: ChildWait,
            },
          ],
        },
      ],
      { initialEntries: ['/?sort=asc'] }
    );
    const host = show(router);
    await vi.waitFor(() => expect(host.textContent).toBe('ascchild'));
    gate.resolve('ready');
    await router.ready();
    await vi.waitFor(() => expect(host.textContent).toBe('ascdone'));
  }
);

it('keeps a skipped server error after parent hydration', async () => {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        id: 'root',
        Component: Parent,
        clientLoader: Object.assign(() => 'new', { hydrate: true }),
        children: [
          {
            index: true,
            id: 'bad',
            hasServerLoader: true,
            ErrorBoundary: RootWait,
            Component: Page,
          },
        ],
      },
    ],
    {
      hydrationData: { loaderData: { root: 'old' }, errors: { bad: 'failed' } },
    }
  );
  await router.ready();
  expect(router.state.errors).toEqual({ bad: 'failed' });
  expect(show(router).textContent).toBe('root');
});
