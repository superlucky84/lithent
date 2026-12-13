import { afterEach, expect, it, vi } from 'vitest';
import { h, mount, render } from 'lithent';
import { renderToString } from 'lithent/ssr';
import {
  createMemoryRouter,
  createRouterHooks,
  RouterProvider,
} from '../index';
import type { Blocker, Fetcher, Router } from '../index';
import { RouterDevtools } from '../devtools';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
  vi.restoreAllMocks();
});

const track = (router: Router) => {
  cleanups.push(() => router.dispose());
  return router;
};
const click = (host: HTMLElement, name: string) => {
  const button = [...host.querySelectorAll('button')].find(
    b => (b.getAttribute('aria-label') || b.textContent?.trim()) === name
  );
  expect(button, name).toBeDefined();
  button!.click();
};
const show = async (router: Router) => {
  const host = document.createElement('div');
  const unmount = render(<RouterDevtools router={router} />, host);
  cleanups.push(unmount);
  await vi.waitFor(() => expect(host.querySelector('button')).toBeTruthy());
  click(host, 'Open router devtools');
  await vi.waitFor(() => expect(host.querySelector('aside')).toBeTruthy());
  return host;
};

it('uses the route context, shows validated data as text and tolerates cycles and getters', async () => {
  const getter = vi.fn(() => {
    throw new Error('do not read');
  });
  const data: Record<string, unknown> = { message: '<img src=x>', count: 12n };
  data.loop = data;
  Object.defineProperty(data, 'danger', { enumerable: true, get: getter });
  const router = track(
    createMemoryRouter(
      [
        {
          id: 'report',
          path: '/report/:slug',
          validateSearch: raw => ({ sortBy: raw.sort }),
          loader: () => data,
          Component: mount(() => () => <RouterDevtools />),
        },
      ],
      {
        initialEntries: ['/report/abc?sort=recent'],
        hydrationData: {
          loaderData: { report: data },
          actionData: { report: 'saved' },
        },
      }
    )
  );
  await router.ready();
  const host = document.createElement('div');
  cleanups.push(render(<RouterProvider isolated router={router} />, host));
  await vi.waitFor(() => expect(host.querySelector('button')).toBeTruthy());
  click(host, 'Open router devtools');
  await vi.waitFor(() => expect(host.textContent).toContain('saved'));
  for (const value of [
    'report',
    'slug',
    'abc',
    'sortBy',
    'recent',
    '<img src=x>',
    'Circular',
    '12n',
  ])
    expect(host.textContent).toContain(value);
  expect(host.querySelector('img')).toBeNull();
  expect(getter).not.toHaveBeenCalled();
});

it('keeps action data visible when loader data exceeds its preview limit', async () => {
  const router = track(
    createMemoryRouter([{ path: '/', id: 'report' }], {
      hydrationData: {
        loaderData: { report: Array(120).fill('row') },
        actionData: { report: 'report saved' },
      },
    })
  );
  await router.ready();
  const host = await show(router);
  expect(host.textContent).toContain('truncated');
  expect(host.textContent).toContain('report saved');
});

it('shows pending fetchers after a large response from another fetcher', async () => {
  const gate = Promise.withResolvers<string>();
  const router = track(
    createMemoryRouter([
      { path: '/' },
      { path: '/rows', loader: () => Array(120).fill('row') },
      { path: '/wait', loader: () => gate.promise },
    ])
  );
  await router.ready();
  const hooks = createRouterHooks(router);
  let first!: Fetcher;
  let second!: Fetcher;
  const Controls = mount(() => {
    first = hooks.useFetcher({ key: 'rows' });
    second = hooks.useFetcher({ key: 'pending-report' });
    return () => null;
  });
  cleanups.push(render(<Controls />, document.createElement('div')));
  const host = await show(router);
  await first.load('/rows');
  const pending = second.load('/wait');
  try {
    click(host, 'Activity');
    await vi.waitFor(() => expect(host.textContent).toContain('truncated'));
    expect(host.textContent).toContain('pending-report');
    expect(host.textContent).toContain('loading');
  } finally {
    gate.resolve('ready');
    await pending;
  }
});

it.each(['after disposal', 'during replacement'])(
  'ignores a stale open request %s',
  async timing => {
    const a = track(createMemoryRouter([{ path: '/' }]));
    const b = track(createMemoryRouter([{ path: '/', id: 'replacement' }]));
    await Promise.all([a.ready(), b.ready()]);
    const subscribe = vi.spyOn(b, 'subscribe');
    let selected = a;
    let refresh!: () => void;
    const Parent = mount(renew => {
      refresh = renew;
      return () => (
        <div data-owner={selected === a ? 'a' : 'b'}>
          <RouterDevtools router={selected} />
        </div>
      );
    });
    const host = document.createElement('div');
    cleanups.push(render(<Parent />, host));
    await vi.waitFor(() => expect(host.querySelector('button')).toBeTruthy());
    click(host, 'Open router devtools');
    await vi.waitFor(() => expect(host.querySelector('aside')).toBeTruthy());
    click(host, 'Close router devtools');
    await vi.waitFor(() => expect(host.querySelector('aside')).toBeNull());
    a.dispose();
    if (timing === 'after disposal') {
      click(host, 'Open router devtools');
      await vi.waitFor(() => expect(host.querySelector('button')).toBeNull());
    }
    selected = b;
    refresh();
    // The old button can still receive a click before the parent redraws.
    if (timing === 'during replacement') click(host, 'Open router devtools');
    await vi.waitFor(() =>
      expect(host.querySelector('[data-owner="b"]')).toBeTruthy()
    );
    expect(host.querySelector('aside')).toBeNull();
    expect(subscribe).not.toHaveBeenCalled();
    click(host, 'Open router devtools');
    await vi.waitFor(() => expect(host.textContent).toContain('replacement'));
  }
);

it('reports real cache entries and TTL, including preloads, and invalidates only the selected route', async () => {
  const now = vi.spyOn(Date, 'now').mockReturnValue(1000);
  const root = vi.fn(() => 1);
  const page = vi.fn(() => 2);
  const router = track(
    createMemoryRouter(
      [
        {
          path: '/',
          id: 'root',
          loader: root,
          staleTime: Infinity,
          children: [{ path: 'item/:id', id: 'item', loader: page }],
        },
      ],
      { initialEntries: ['/item/a'], staleTime: 10000 }
    )
  );
  await router.ready();
  // The query string adds a second cache key for both root and item.
  await router.preloadRoute('/item/b?q=two');
  const host = await show(router);
  click(host, 'Cache');
  await vi.waitFor(() => expect(host.textContent).toContain('/item/b?q=two'));
  expect(host.textContent).toContain('10s');
  expect(host.textContent).toContain('∞');
  now.mockReturnValue(12000);
  await vi.waitFor(() => expect(host.textContent).toContain('Stale'));
  expect(root).toHaveBeenCalledTimes(2);
  expect(page).toHaveBeenCalledTimes(2);
  click(host, 'Invalidate item');
  await vi.waitFor(() =>
    expect(host.textContent).not.toContain('/item/b?q=two')
  );
  expect(page).toHaveBeenCalledTimes(3);
  expect(root).toHaveBeenCalledTimes(2);
  expect(router.state.location.pathname).toBe('/item/a');
});

it('observes fetchers, blockers and navigation without registering a blocker', async () => {
  const gate = Promise.withResolvers<string>();
  const router = track(
    createMemoryRouter([
      { path: '/' },
      { path: '/wait', loader: () => gate.promise },
    ])
  );
  await router.ready();
  const hooks = createRouterHooks(router);
  let fetcher!: Fetcher;
  let blocker!: Blocker;
  const Controls = mount(() => {
    fetcher = hooks.useFetcher({ key: 'report-fetch' });
    blocker = hooks.useBlocker(true);
    return () => null;
  });
  cleanups.push(render(<Controls />, document.createElement('div')));
  const host = await show(router);
  click(host, 'Activity');
  const task = fetcher.load('/wait');
  await router.navigate('/wait?q=1#draft');
  await vi.waitFor(() => {
    expect(host.textContent).toContain('report-fetch');
    expect(host.textContent).toContain('loading');
    expect(host.textContent).toContain('blocked');
    expect(host.textContent).toContain('/wait?q=1#draft');
  });
  blocker.proceed();
  await vi.waitFor(() => expect(host.textContent).toContain('proceeding'));
  gate.resolve('fetched');
  await task;
  await vi.waitFor(() => {
    expect(host.textContent).toContain('fetched');
    expect(host.textContent).toContain('unblocked');
  });
});

it('isolates explicit routers, releases subscriptions on switch and close, and cleans up timers', async () => {
  const make = (id: string) =>
    track(createMemoryRouter([{ path: '/', id, loader: () => id }]));
  const a = make('alpha'),
    b = make('beta');
  await Promise.all([a.ready(), b.ready()]);
  const subscriptions = (router: Router) => {
    const subscribe = router.subscribe;
    const off = vi.fn();
    vi.spyOn(router, 'subscribe').mockImplementation(listener => {
      const stop = subscribe(listener);
      return () => {
        stop();
        off();
      };
    });
    return off;
  };
  const offA = subscriptions(a),
    offB = subscriptions(b);
  const timers = vi.spyOn(globalThis, 'setInterval');
  const clear = vi.spyOn(globalThis, 'clearInterval');
  let selected = a;
  let refresh!: () => void;
  const Parent = mount(renew => {
    refresh = renew;
    return () => <RouterDevtools router={selected} />;
  });
  const host = document.createElement('div');
  const unmount = render(<Parent />, host);
  await vi.waitFor(() => expect(host.querySelector('button')).toBeTruthy());
  expect(a.subscribe).not.toHaveBeenCalled();
  click(host, 'Open router devtools');
  await vi.waitFor(() => expect(host.textContent).toContain('alpha'));
  selected = b;
  refresh();
  await vi.waitFor(() => expect(host.textContent).toContain('beta'));
  expect(host.textContent).not.toContain('alpha');
  expect(offA).toHaveBeenCalledTimes(1);
  click(host, 'Cache');
  await vi.waitFor(() => expect(timers).toHaveBeenCalled());
  const timer = timers.mock.results.at(-1)!.value;
  click(host, 'Close router devtools');
  await vi.waitFor(() => expect(offB).toHaveBeenCalledTimes(1));
  expect(clear).toHaveBeenCalledWith(timer);
  click(host, 'Open router devtools');
  await vi.waitFor(() => expect(host.textContent).toContain('beta'));
  unmount();
  expect(offB).toHaveBeenCalledTimes(2);
});

it('removes an open inspector when its router is disposed', async () => {
  const router = track(createMemoryRouter([{ path: '/' }]));
  await router.ready();
  const host = await show(router);
  router.dispose();
  await vi.waitFor(() => expect(host.querySelector('.lr-devtools')).toBeNull());
});

it('renders no inspector or subscriptions during SSR', () => {
  const router = track(createMemoryRouter([{ path: '/' }]));
  const subscribe = vi.spyOn(router, 'subscribe');
  expect(renderToString(<RouterDevtools router={router} />)).not.toContain(
    'devtools'
  );
  expect(subscribe).not.toHaveBeenCalled();
});

it.each([true, false])(
  'keeps a skipped child failure (own boundary %s) until retry',
  async own => {
    const root = vi.fn(() => 1);
    const child = vi
      .fn(() => 2)
      .mockImplementationOnce(() => {
        throw Error('failed');
      });
    const router = track(
      createMemoryRouter([
        {
          path: '/',
          id: 'root',
          loader: root,
          staleTime: Infinity,
          children: [
            {
              index: true,
              id: 'child',
              loader: child,
              ErrorBoundary: own ? mount(() => () => null) : undefined,
            },
          ],
        },
      ])
    );
    await router.ready();
    const host = await show(router);
    click(host, 'Cache');
    await vi.waitFor(() => expect(host.textContent).toContain('Invalidate'));
    click(host, 'Invalidate root');
    await vi.waitFor(() => expect(root).toHaveBeenCalledTimes(2));
    await vi.waitFor(() => expect(router.state.navigation.state).toBe('idle'));
    expect(child).toHaveBeenCalledTimes(1);
    expect(router.state.errors?.[own ? 'child' : 'root']).toEqual(
      Error('failed')
    );
    await router.invalidate('child');
    expect(router.state.errors).toBeNull();
    expect(router.state.loaderData.child).toBe(2);
  }
);

it('does not replay a recovered middleware failure through a skipped child', async () => {
  let failed = true;
  const child = vi.fn(() => 2);
  const router = track(
    createMemoryRouter([
      {
        path: '/',
        id: 'root',
        loader: () => 1,
        clientMiddleware: [
          (_, next) => {
            if (failed) throw Error('blocked');
            return next();
          },
        ],
        children: [{ index: true, id: 'child', loader: child }],
      },
    ])
  );
  await router.ready();
  expect(router.state.errors?.root).toEqual(Error('blocked'));
  failed = false;
  await router.invalidate('root');
  expect(router.state.errors).toBeNull();
  expect(router.state.loaderData.root).toBe(1);
  expect(child).not.toHaveBeenCalled();
});

it('previews built-ins and boundary errors without invoking user accessors', async () => {
  const getter = vi.fn(() => {
    throw Error('unexpected access');
  });
  const entries = new Map<string, unknown>();
  entries.set('loop', entries);
  entries.set('items', new Set(['unique-item']));
  Object.defineProperty(entries, Symbol.iterator, { get: getter });
  const date = new Date('2026-01-02T00:00:00Z');
  Object.defineProperty(date, 'toJSON', { get: getter });
  const error = new Error('hidden');
  Object.defineProperty(error, 'message', { get: getter });
  const router = track(
    createMemoryRouter([
      {
        path: '/',
        id: 'root',
        loader: () => ({
          entries,
          date,
          error,
          issue: new Error('data issue'),
        }),
        children: [
          {
            index: true,
            id: 'bad',
            ErrorBoundary: mount(() => () => null),
            loader: () => {
              throw Error('boundary issue');
            },
          },
        ],
      },
    ])
  );
  await router.ready();
  const host = await show(router);
  for (const label of [
    '2026-01-02T00:00:00.000Z',
    'Map',
    'Set',
    'unique-item',
    'Circular',
    'data issue',
    'boundary issue',
    'Accessor',
  ])
    expect(host.textContent).toContain(label);
  expect(getter).not.toHaveBeenCalled();
});
