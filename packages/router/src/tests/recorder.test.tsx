import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, mount, nextTick } from 'lithent';
import { createAgentBridge, registerAgentTool } from 'lithent/agent';
import { ErrorBoundary } from 'lithent/helper';
import { cleanup, render } from 'lithent/test';
import {
  Outlet,
  RouterProvider,
  createHashRouter,
  createMemoryRouter,
  data,
  redirect,
  submit,
  useBlocker,
  useFetcher,
} from '../index';
import type { Blocker, Fetcher, RouteObject } from '../index';
import { connectLithentAxtape } from '../axtape';
import { createLithentRecorder } from '../recorder';
import type {
  LithentRecorder,
  LithentRecorderEvent,
  LithentRecorderOptions,
} from '../recorder';

/** docs/ax-recorder Phases 4–6. */

const made: LithentRecorder[] = [];
const recorder = (options?: LithentRecorderOptions) => {
  const lithent = createLithentRecorder(options);
  made.push(lithent);
  return lithent;
};

afterEach(() => {
  cleanup();
  made.splice(0).forEach(lithent => lithent.dispose());
  vi.useRealTimers();
  vi.restoreAllMocks();
});

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return { promise, resolve, reject };
};

const settled = () => new Promise(resolve => setTimeout(resolve, 0));

type Kind = LithentRecorderEvent['kind'];
type Of<K extends Kind> = LithentRecorderEvent & { kind: K };
const eventsOf = <K extends Kind>(lithent: LithentRecorder, kind: K) =>
  lithent.captureTurnTrace().events.filter((e): e is Of<K> => e.kind === kind);

/** Events without the times, which differ from run to run. */
const plain = (events: LithentRecorderEvent[]) =>
  events.map(event => {
    const rest: Record<string, unknown> = { ...event };
    delete rest.at;
    delete rest.ms;
    return rest;
  });

const Page = mount(() => () => <main>page</main>);
const Layout = mount(() => () => (
  <div>
    <Outlet />
  </div>
));

describe('navigations, loaders, and actions', () => {
  it('records the first load from its first loader on', async () => {
    const lithent = recorder();
    const before = Date.now();
    const router = lithent.connect(
      createMemoryRouter,
      [
        {
          id: 'root',
          path: '/',
          loader: () => 'root data',
          children: [
            { id: 'user', path: 'users/:id', loader: async () => 'user data' },
          ],
        },
      ],
      { initialEntries: ['/users/7?tab=posts&q='] }
    );
    expect(plain(lithent.captureTurnTrace().events)).toEqual([
      { kind: 'navigation', path: '/users/7', query: ['tab', 'q'] },
      { kind: 'loader', route: 'root', result: 'ok', done: 1 },
      { kind: 'loader', route: 'user' },
    ]);
    await router.ready();
    const { events } = lithent.captureTurnTrace();
    expect(plain(events)).toEqual([
      {
        kind: 'navigation',
        path: '/users/7',
        query: ['tab', 'q'],
        routes: ['root', 'user'],
        result: 'ok',
        done: 3,
      },
      { kind: 'loader', route: 'root', result: 'ok', done: 1 },
      { kind: 'loader', route: 'user', result: 'ok', done: 2 },
    ]);
    expect(router.state.loaderData).toEqual({
      root: 'root data',
      user: 'user data',
    });
    for (const event of events) {
      expect(event.at).toBeGreaterThanOrEqual(before);
      expect(event.at).toBeLessThanOrEqual(Date.now());
    }
  });

  it('records a page without loaders, a hash change, and back', async () => {
    const lithent = recorder();
    const router = lithent.connect(createMemoryRouter, [
      { id: 'home', path: '/' },
      { id: 'about', path: '/about' },
    ]);
    await router.navigate('/about');
    await router.navigate('/about#team');
    await router.navigate(-2);
    await settled();
    expect(plain(lithent.captureTurnTrace().events)).toEqual([
      {
        kind: 'navigation',
        path: '/',
        action: 'POP',
        routes: ['home'],
        result: 'ok',
        done: 1,
      },
      {
        kind: 'navigation',
        path: '/about',
        action: 'PUSH',
        routes: ['about'],
        result: 'ok',
        done: 2,
      },
      {
        kind: 'navigation',
        path: '/about',
        action: 'PUSH',
        routes: ['about'],
        result: 'ok',
        done: 3,
      },
      {
        kind: 'navigation',
        path: '/',
        action: 'POP',
        routes: ['home'],
        result: 'ok',
        done: 4,
      },
    ]);
  });

  it('records the pages of a hash router', async () => {
    window.history.replaceState(null, '', '/app.html#/users/7?tab=posts');
    const lithent = recorder();
    const router = lithent.connect(createHashRouter, [
      { id: 'user', path: '/users/:id', loader: async () => 'user' },
      { id: 'about', path: '/about' },
    ]);
    await router.ready();
    await router.navigate('/about');
    expect(plain(eventsOf(lithent, 'navigation'))).toMatchObject([
      { path: '/users/7', query: ['tab'], routes: ['user'], result: 'ok' },
      { path: '/about', action: 'PUSH', routes: ['about'], result: 'ok' },
    ]);
    router.dispose();
    window.history.replaceState(null, '', '/');
  });

  it('shows which loader lost: a newer navigation aborts the older one', async () => {
    const slow = deferred<string>();
    const lithent = recorder();
    const router = lithent.connect(createMemoryRouter, [
      { id: 'home', path: '/' },
      { id: 'slow', path: '/slow', loader: () => slow.promise },
      { id: 'fast', path: '/fast', loader: async () => 'fast' },
    ]);
    const first = router.navigate('/slow');
    await router.navigate('/fast');
    slow.resolve('late');
    await first;
    expect(plain(lithent.captureTurnTrace().events).slice(1)).toEqual([
      { kind: 'navigation', path: '/slow', result: 'replaced', done: 2 },
      { kind: 'loader', route: 'slow', result: 'aborted', done: 5 },
      {
        kind: 'navigation',
        path: '/fast',
        action: 'PUSH',
        routes: ['fast'],
        result: 'ok',
        done: 4,
      },
      { kind: 'loader', route: 'fast', result: 'ok', done: 3 },
    ]);
  });

  it('ends a load that a change without loaders replaced', async () => {
    const slow = deferred<string>();
    const lithent = recorder();
    const router = lithent.connect(createMemoryRouter, [
      { id: 'home', path: '/' },
      { id: 'slow', path: '/slow', loader: () => slow.promise },
    ]);
    const first = router.navigate('/slow');
    await router.navigate('/#top');
    slow.resolve('late');
    await first;
    expect(
      eventsOf(lithent, 'navigation').map(e => [e.path, e.result, e.to])
    ).toEqual([
      ['/', 'ok', undefined],
      ['/slow', 'replaced', undefined],
      ['/', 'ok', undefined],
    ]);
  });

  it('keeps the order in which loaders finished within one millisecond', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000);
    const parent = deferred<string>();
    const child = deferred<string>();
    const lithent = recorder();
    const router = lithent.connect(createMemoryRouter, [
      {
        id: 'parent',
        path: '/',
        loader: () => parent.promise,
        children: [{ id: 'child', index: true, loader: () => child.promise }],
      },
    ]);
    child.resolve('child');
    parent.resolve('parent');
    await router.ready();
    const [a, b] = eventsOf(lithent, 'loader');
    expect([a.route, a.at, a.ms]).toEqual(['parent', 1_000, 0]);
    expect(b.done).toBeLessThan(a.done!);
  });

  it('follows a redirect as a new navigation', async () => {
    const lithent = recorder();
    const router = lithent.connect(createMemoryRouter, [
      { id: 'home', path: '/' },
      { id: 'old', path: '/old', loader: () => redirect('/new') },
      {
        id: 'thrown',
        path: '/thrown',
        loader: async () => {
          throw redirect('/new', 301);
        },
      },
      { id: 'new', path: '/new' },
    ]);
    await router.navigate('/old');
    await router.navigate('/thrown');
    expect(router.state.location.pathname).toBe('/new');
    expect(
      eventsOf(lithent, 'navigation').map(e => [e.path, e.result])
    ).toEqual([
      ['/', 'ok'],
      ['/old', 'replaced'],
      ['/new', 'ok'],
      ['/thrown', 'replaced'],
      ['/new', 'ok'],
    ]);
    expect(eventsOf(lithent, 'loader').map(e => [e.result, e.status])).toEqual([
      ['redirect', 302],
      ['redirect', 301],
    ]);
  });

  it('records lazy routes, and clientLoader with the loader it calls', async () => {
    const lithent = recorder();
    const clientLoader = Object.assign(
      ({ serverLoader }: { serverLoader: () => Promise<string> }) =>
        serverLoader().then(text => `${text}!`),
      { hydrate: true as const }
    );
    const router = lithent.connect(createMemoryRouter, [
      { id: 'home', path: '/' },
      {
        id: 'lazy',
        path: '/lazy',
        lazy: async () => ({
          default: Page,
          loader: () => 'from loader',
          clientLoader: clientLoader as never,
        }),
      },
    ]);
    await router.navigate('/lazy');
    expect(router.state.loaderData.lazy).toBe('from loader!');
    expect(router.state.matches[0].route.clientLoader!.hydrate).toBe(true);
    expect(plain(lithent.captureTurnTrace().events).slice(2)).toEqual([
      { kind: 'clientLoader', route: 'lazy', result: 'ok', done: 3 },
      { kind: 'loader', route: 'lazy', result: 'ok', done: 2 },
    ]);
  });

  it('keeps one entry for a submission, its reload, and its redirect', async () => {
    const lithent = recorder();
    const router = lithent.connect(
      createMemoryRouter,
      [
        {
          id: 'notes',
          path: '/notes',
          loader: async () => 'notes',
          action: async () => ({ saved: true }),
        },
        { id: 'note', path: '/notes/:id' },
        {
          id: 'new',
          path: '/new',
          clientAction: async () => redirect('/notes/3'),
        },
      ],
      { initialEntries: ['/notes'] }
    );
    await router.ready();
    lithent.clear();

    await submit(router, { title: 'x' }, { method: 'post' });
    await submit(router, { title: 'x' }, { method: 'put', action: '/new' });
    expect(router.state.location.pathname).toBe('/notes/3');
    expect(plain(lithent.captureTurnTrace().events)).toEqual([
      {
        kind: 'navigation',
        path: '/notes',
        method: 'POST',
        action: 'REPLACE',
        routes: ['notes'],
        result: 'ok',
        done: 5,
      },
      { kind: 'action', route: 'notes', result: 'ok', done: 3 },
      { kind: 'loader', route: 'notes', result: 'ok', done: 4 },
      {
        kind: 'navigation',
        path: '/new',
        method: 'PUT',
        to: '/notes/3',
        action: 'PUSH',
        routes: ['note'],
        result: 'ok',
        done: 7,
      },
      {
        kind: 'clientAction',
        route: 'new',
        status: 302,
        result: 'redirect',
        done: 6,
      },
    ]);
  });

  it('ends a submission that failed before anything was loaded', async () => {
    const lithent = recorder();
    const router = lithent.connect(createMemoryRouter, [
      {
        id: 'home',
        path: '/',
        action: () => {
          throw new Error('no');
        },
      },
    ]);
    await submit(router, { a: '1' }, { method: 'post' });
    const [, submission] = eventsOf(lithent, 'navigation');
    expect(plain([submission])).toEqual([
      {
        kind: 'navigation',
        path: '/',
        method: 'POST',
        routes: ['home'],
        result: 'error',
        done: 3,
      },
    ]);
    // The next navigation is a new one.
    await router.navigate('/?x=1');
    expect(eventsOf(lithent, 'navigation')).toHaveLength(3);
    expect(eventsOf(lithent, 'navigation')[2].result).toBe('ok');
  });

  it('gives each navigation its own end when a view transition delays the news', async () => {
    const updates: (() => unknown)[] = [];
    const doc = document as unknown as Record<string, unknown>;
    doc.startViewTransition = (update: () => unknown) => {
      updates.push(update);
      return {};
    };
    try {
      const b = deferred<string>();
      const lithent = recorder();
      const router = lithent.connect(createMemoryRouter, [
        { id: 'home', path: '/' },
        { id: 'a', path: '/a' },
        { id: 'b', path: '/b', loader: () => b.promise },
      ]);
      await router.navigate('/a', { viewTransition: true });
      const next = router.navigate('/b');
      await updates[0]();
      b.resolve('b');
      await next;
      expect(
        eventsOf(lithent, 'navigation').map(e => [e.path, e.result, e.routes])
      ).toEqual([
        ['/', 'ok', ['home']],
        ['/a', 'ok', ['a']],
        ['/b', 'ok', ['b']],
      ]);
    } finally {
      delete doc.startViewTransition;
    }
  });

  it('adds no navigation when a view transition delivers old news', async () => {
    const updates: (() => unknown)[] = [];
    const doc = document as unknown as Record<string, unknown>;
    doc.startViewTransition = (update: () => unknown) => {
      updates.push(update);
      return {};
    };
    try {
      const lithent = recorder();
      const router = lithent.connect(createMemoryRouter, [
        { id: 'home', path: '/' },
        { id: 'a', path: '/a' },
        { id: 'b', path: '/b' },
        { id: 'c', path: '/c' },
      ]);
      await router.navigate('/a', { viewTransition: true });
      await router.navigate('/b');
      await updates[0]();
      await router.navigate('/c');
      expect(
        eventsOf(lithent, 'navigation').map(e => [e.path, e.result])
      ).toEqual([
        ['/', 'ok'],
        ['/a', 'ok'],
        ['/b', 'ok'],
        ['/c', 'ok'],
      ]);
    } finally {
      delete doc.startViewTransition;
    }
  });

  it('keeps two submissions of the same form data apart', async () => {
    const answers = [deferred<string>(), deferred<string>()];
    let calls = 0;
    const lithent = recorder();
    const router = lithent.connect(createMemoryRouter, [
      { id: 'home', path: '/', action: () => answers[calls++].promise },
    ]);
    await router.ready();
    lithent.clear();
    const form = new FormData();
    form.set('a', '1');
    const first = submit(router, form, { method: 'post' });
    const second = submit(router, form, { method: 'post' });
    answers[1].resolve('second');
    await second;
    answers[0].resolve('first');
    await first;
    expect(eventsOf(lithent, 'navigation').map(e => e.result)).toEqual([
      'replaced',
      'ok',
    ]);
  });

  it('starts a query builder once, not once per reader', async () => {
    let queries = 0;
    const lithent = recorder();
    const router = lithent.connect(createMemoryRouter, [
      {
        id: 'home',
        path: '/',
        loader: () => ({
          then: (resolve: (rows: string[]) => void) => {
            queries += 1;
            resolve(['row']);
          },
        }),
      },
    ]);
    await router.ready();
    expect(router.state.loaderData.home).toEqual(['row']);
    expect(queries).toBe(1);
    expect(eventsOf(lithent, 'loader')[0].result).toBe('ok');
  });

  it('leaves the given routes alone and passes their errors on', () => {
    const loader = () => 'data';
    const routes: RouteObject[] = [{ id: 'home', path: '/', loader }];
    const lithent = recorder();
    lithent.connect(createMemoryRouter, routes);
    expect(routes).toEqual([{ id: 'home', path: '/', loader }]);
    expect(() =>
      lithent.connect(createMemoryRouter, [
        { id: 'x', path: '/' },
        { id: 'x', path: '/b' },
      ])
    ).toThrow('Duplicate route id "x"');
  });
});

describe('fetchers, blockers, and scrolling', () => {
  const withFetcher = (
    lithent: LithentRecorder,
    routes: RouteObject[],
    options?: { key?: string }
  ) => {
    let fetcher!: Fetcher;
    const Home = mount(() => {
      fetcher = useFetcher(options);
      return () => <main>{fetcher.state}</main>;
    });
    const router = lithent.connect(createMemoryRouter, [
      { id: 'home', path: '/', Component: Home as never },
      ...routes,
    ]);
    const view = render(<RouterProvider router={router} />);
    lithent.clear();
    return { router, view, fetcher: () => fetcher };
  };

  it('records loads, and a load that a newer one replaced', async () => {
    const answers = [deferred<string>(), deferred<string>()];
    let calls = 0;
    const lithent = recorder();
    const { fetcher } = withFetcher(
      lithent,
      [{ id: 'api', path: '/api', loader: () => answers[calls++].promise }],
      { key: 'search' }
    );
    const first = fetcher().load('/api?q=a');
    const second = fetcher().load('/api?q=ab');
    answers[1].resolve('ab');
    await second;
    answers[0].resolve('a');
    await first;
    expect(fetcher().data).toBe('ab');
    const fetched = {
      kind: 'fetcher',
      key: 'search',
      method: 'GET',
      path: '/api',
      query: ['q'],
    };
    expect(plain(lithent.captureTurnTrace().events)).toEqual([
      { ...fetched, result: 'aborted', done: 2 },
      { kind: 'loader', route: 'api', result: 'aborted', done: 5 },
      { ...fetched, result: 'ok', done: 4 },
      { kind: 'loader', route: 'api', result: 'ok', done: 3 },
    ]);
  });

  it('records a submission until its reload is done, and a failed one', async () => {
    const lithent = recorder();
    let fail = false;
    const { fetcher, router } = withFetcher(lithent, [
      {
        id: 'api',
        path: '/api',
        action: async () => {
          if (fail) throw data('no', { status: 422 });
          return 'saved';
        },
      },
    ]);
    await fetcher().submit({ a: '1' }, { method: 'post', action: '/api' });
    expect(plain(eventsOf(lithent, 'fetcher'))).toEqual([
      {
        kind: 'fetcher',
        key: expect.stringMatching(/^__fetcher_/),
        method: 'POST',
        path: '/api',
        result: 'ok',
        done: 4,
      },
    ]);
    expect(eventsOf(lithent, 'navigation')).toHaveLength(1); // the reload
    fail = true;
    await fetcher().submit({ a: '1' }, { method: 'post', action: '/api' });
    expect(eventsOf(lithent, 'fetcher').map(e => e.result)).toEqual([
      'ok',
      'error',
    ]);
    expect(eventsOf(lithent, 'action').map(e => [e.result, e.status])).toEqual([
      ['ok', undefined],
      ['error', 422],
    ]);
    expect(router.state.errors).toBeTruthy();
  });

  it('tells a failed run of a fetcher from the next one', async () => {
    let fail = true;
    let fetcher!: Fetcher;
    const Shell = mount(() => {
      fetcher = useFetcher();
      return () => (
        <div>
          {fetcher.state}
          <Outlet />
        </div>
      );
    });
    const lithent = recorder();
    const router = lithent.connect(createMemoryRouter, [
      {
        id: 'root',
        path: '/',
        Component: Shell as never,
        children: [
          {
            id: 'home',
            index: true,
            ErrorBoundary: Page as never,
            action: async () => {
              if (fail) throw new Error('no');
              return 'saved';
            },
          },
        ],
      },
    ]);
    render(<RouterProvider router={router} />);
    const save = () =>
      fetcher.submit({ a: '1' }, { method: 'post', action: '/?index' });
    await save();
    fail = false;
    await save();
    expect(eventsOf(lithent, 'fetcher').map(e => e.result)).toEqual([
      'error',
      'ok',
    ]);
  });

  it('records a saved submission whose redirect left the page', async () => {
    const lithent = recorder();
    const { fetcher, router } = withFetcher(
      lithent,
      [
        { id: 'save', path: '/save', action: () => redirect('/done') },
        { id: 'done', path: '/done', loader: async () => 'done' },
      ],
      { key: 'save' }
    );
    await fetcher().submit({ a: '1' }, { method: 'post', action: '/save' });
    await settled();
    expect(router.state.location.pathname).toBe('/done');
    expect(eventsOf(lithent, 'fetcher').map(e => e.result)).toEqual(['ok']);
  });

  it('leaves the fetchers of a key that is not a string alone', async () => {
    const failed = vi.spyOn(console, 'error');
    const lithent = recorder();
    const { fetcher } = withFetcher(
      lithent,
      [{ id: 'api', path: '/api', loader: () => 'data' }],
      { key: 42 as unknown as string }
    );
    await fetcher().load('/api');
    expect([fetcher().state, fetcher().data]).toEqual(['idle', 'data']);
    expect(eventsOf(lithent, 'fetcher')).toMatchObject([
      { key: '42', result: 'ok' },
    ]);
    expect(failed).not.toHaveBeenCalled();
  });

  it('ends a fetcher whose component is gone', async () => {
    const answer = deferred<string>();
    const lithent = recorder();
    const { fetcher, router } = withFetcher(lithent, [
      { id: 'api', path: '/api', loader: () => answer.promise },
      { id: 'other', path: '/other' },
    ]);
    const load = fetcher().load('/api');
    expect(eventsOf(lithent, 'fetcher')[0].result).toBeUndefined();
    await router.navigate('/other');
    await settled();
    expect(eventsOf(lithent, 'fetcher')[0].result).toBe('aborted');
    answer.resolve('late');
    await load;
    expect(eventsOf(lithent, 'loader')[0].result).toBe('aborted');
  });

  it('records a blocked navigation, and the navigation after proceed()', async () => {
    let blocker!: Blocker;
    const Home = mount(() => {
      blocker = useBlocker(true);
      return () => <main>{blocker.state}</main>;
    });
    const lithent = recorder();
    const router = lithent.connect(createMemoryRouter, [
      { id: 'home', path: '/', Component: Home as never },
      { id: 'other', path: '/other' },
    ]);
    render(<RouterProvider router={router} />);
    lithent.clear();
    await router.navigate('/other?draft=1');
    expect(router.state.location.pathname).toBe('/');
    expect(plain(lithent.captureTurnTrace().events)).toEqual([
      { kind: 'blocked', path: '/other', query: ['draft'] },
    ]);
    blocker.proceed();
    await settled();
    expect(
      lithent
        .captureTurnTrace()
        .events.map(e => [e.kind, 'path' in e && e.path])
    ).toEqual([
      ['blocked', '/other'],
      ['navigation', '/other'],
    ]);
  });

  it('keeps the first and the last position of a run of scrolls', async () => {
    const lithent = recorder();
    const router = lithent.connect(createMemoryRouter, [
      { id: 'home', path: '/' },
      { id: 'b', path: '/b' },
    ]);
    const scrollTo = (x: number, y: number) => {
      vi.spyOn(window, 'scrollX', 'get').mockReturnValue(x);
      vi.spyOn(window, 'scrollY', 'get').mockReturnValue(y);
      window.dispatchEvent(new Event('scroll'));
    };
    scrollTo(0, 10.4);
    await router.navigate('/b');
    [800, 810, 1200].forEach(y => scrollTo(0, y));
    expect(plain(lithent.captureTurnTrace().events).slice(1)).toEqual([
      { kind: 'scroll', x: 0, y: 10 },
      expect.objectContaining({ kind: 'navigation', path: '/b' }),
      { kind: 'scroll', x: 0, y: 800 },
      { kind: 'scroll', x: 0, y: 1200 },
    ]);
  });
});

describe('agent actions', () => {
  const withTools = () => {
    const bridge = createAgentBridge();
    const lithent = recorder({ bridge });
    const seen: unknown[] = [];
    registerAgentTool(bridge, {
      name: 'add',
      description: 'Add a note',
      params: { text: { type: String, required: true }, tag: { type: String } },
      run: args => {
        seen.push(args);
        return 'added';
      },
    });
    return { bridge, lithent, seen };
  };

  it('records the tool, the names of its arguments, and the result code', async () => {
    const { bridge, lithent, seen } = withTools();
    expect(await bridge.callTool('add', { text: 'secret' })).toEqual({
      ok: true,
      value: 'added',
    });
    expect(seen).toEqual([{ text: 'secret' }]);
    expect((await bridge.callTool('add', { note: 'secret' })).ok).toBe(false);
    expect((await bridge.callTool('nope')).ok).toBe(false);
    expect(plain(lithent.captureTurnTrace().events)).toEqual([
      {
        kind: 'agentAction',
        tool: 'add',
        args: ['text'],
        result: 'ok',
        done: 1,
      },
      {
        kind: 'agentAction',
        tool: 'add',
        args: [],
        result: 'INVALID_PARAMS',
        done: 2,
      },
      {
        kind: 'agentAction',
        tool: 'nope',
        args: [],
        result: 'NOT_FOUND',
        done: 3,
      },
    ]);
  });

  it('answers unreadable arguments as the bridge does', async () => {
    const { bridge, lithent } = withTools();
    const hostile = new Proxy(
      {},
      {
        has: () => {
          throw new Error('no');
        },
        get: () => {
          throw new Error('no');
        },
      }
    );
    const result = await bridge.callTool('add', hostile);
    expect(result).toMatchObject({
      ok: false,
      error: { code: 'INVALID_PARAMS' },
    });
    expect(eventsOf(lithent, 'agentAction')[0].result).toBe('INVALID_PARAMS');
  });

  it('works without a router and gives the bridge back', async () => {
    const { bridge, lithent } = withTools();
    const second = recorder({ bridge });
    await bridge.callTool('add', { text: 'a' });
    expect(eventsOf(lithent, 'agentAction')).toHaveLength(1);
    expect(eventsOf(second, 'agentAction')).toHaveLength(1);
    lithent.dispose(); // not the last one made
    await bridge.callTool('add', { text: 'b' });
    expect(eventsOf(lithent, 'agentAction')).toHaveLength(1);
    expect(eventsOf(second, 'agentAction')).toHaveLength(2);
    second.dispose();
    expect((await bridge.callTool('add', { text: 'c' })).ok).toBe(true);
    expect(eventsOf(second, 'agentAction')).toHaveLength(2);
    const alone = createAgentBridge();
    const { callTool } = alone;
    recorder({ bridge: alone }).dispose();
    expect(alone.callTool).toBe(callTool);
  });
});

describe('errors', () => {
  const Failure = mount<{ error: unknown }>((_renew, props) => () => (
    <main>{`failed: ${String((props.error as Error).message ?? (props.error as { status: number }).status)}`}</main>
  ));

  it('reports a loader error once, after it is on the tape', async () => {
    const onTape: unknown[] = [];
    const onError = vi.fn(() => {
      onTape.push(plain(eventsOf(lithent, 'error')));
    });
    const lithent = recorder({ onError });
    const failure = new TypeError('boom');
    const router = lithent.connect(createMemoryRouter, [
      {
        id: 'root',
        path: '/',
        Component: Layout as never,
        ErrorBoundary: Failure as never,
        children: [
          { id: 'home', index: true },
          {
            id: 'bad',
            path: 'bad',
            loader: async () => {
              throw failure;
            },
          },
        ],
      },
    ]);
    const view = render(<RouterProvider router={router} />);
    await router.navigate('/bad');
    await settled();
    expect(view.container.textContent).toBe('failed: boom');
    expect(onError).toHaveBeenCalledTimes(1);
    expect(onError).toHaveBeenCalledWith(failure);
    expect(onTape).toEqual([
      [{ kind: 'error', route: 'bad', message: 'TypeError: boom' }],
    ]);
    // The same object, thrown again after the error screen was gone.
    await router.navigate('/');
    await router.navigate('/bad');
    expect(router.state.errors).toEqual({ root: failure });
    await settled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(eventsOf(lithent, 'error')).toHaveLength(1);
  });

  it('reports a thrown text once while its error screen stays', async () => {
    const onError = vi.fn();
    const lithent = recorder({ onError });
    const router = lithent.connect(createMemoryRouter, [
      {
        id: 'home',
        path: '/',
        loader: () => {
          throw 'no';
        },
      },
      { id: 'next', path: '/next', loader: async () => 'next' },
    ]);
    await router.ready();
    await router.navigate('/#top');
    await router.navigate('/next');
    await settled();
    expect(onError.mock.calls).toEqual([['no']]);
  });

  it('reports an error thrown while a route draws or updates', async () => {
    const onError = vi.fn();
    const lithent = recorder({ onError });
    let explode!: () => void;
    const Bad = mount(renew => {
      let bad = false;
      explode = () => {
        bad = true;
        renew();
      };
      return () => {
        if (bad) throw new Error('while drawing');
        return <p>fine</p>;
      };
    });
    const router = lithent.connect(createMemoryRouter, [
      {
        id: 'home',
        path: '/',
        Component: Bad as never,
        ErrorBoundary: Failure as never,
      },
    ]);
    const view = render(<RouterProvider router={router} />);
    explode();
    await nextTick();
    await settled();
    expect(view.container.textContent).toBe('failed: while drawing');
    expect(onError).toHaveBeenCalledTimes(1);
    expect(plain(eventsOf(lithent, 'error'))).toEqual([
      { kind: 'error', message: 'Error: while drawing' },
    ]);
  });

  it('takes errors of an ErrorBoundary outside the router', async () => {
    const onError = vi.fn();
    const lithent = recorder({ onError });
    const Bad = mount(() => () => {
      throw 'a string';
    });
    const view = render(
      <ErrorBoundary fallback={() => <p>oops</p>} onError={lithent.capture}>
        <Bad />
      </ErrorBoundary>
    );
    await settled();
    expect(view.container.textContent).toBe('oops');
    expect(onError).toHaveBeenCalledWith('a string');
    lithent.capture(Object.create(null));
    expect(eventsOf(lithent, 'error').map(e => e.message)).toEqual([
      'a string',
      'object',
    ]);
  });

  it('records 4xx responses without reporting them, and reports a 503', async () => {
    const onError = vi.fn();
    const lithent = recorder({ onError });
    const router = lithent.connect(
      createMemoryRouter,
      [
        { id: 'home', path: '/' },
        {
          id: 'gone',
          path: '/gone',
          loader: () => {
            throw data(null, { status: 410, statusText: 'Gone' });
          },
        },
        {
          id: 'down',
          path: '/down',
          loader: () => {
            throw new Response('secret body', {
              status: 503,
              statusText: 'Down',
            });
          },
        },
      ],
      { initialEntries: ['/unknown'] }
    );
    await router.navigate('/gone');
    await settled();
    expect(onError).not.toHaveBeenCalled();
    await router.navigate('/down');
    await settled();
    expect(onError).toHaveBeenCalledTimes(1);
    lithent.capture(new Response(null, { status: 404 }));
    await settled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(plain(eventsOf(lithent, 'error'))).toEqual([
      expect.objectContaining({ status: 404, message: 'Not Found' }),
      { kind: 'error', route: 'gone', status: 410, message: 'Gone' },
      { kind: 'error', route: 'down', status: 503, message: 'Down' },
      { kind: 'error', status: 404, message: '' },
    ]);
  });

  it('keeps the error screen when onError itself fails', async () => {
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    const failures = [
      () => {
        throw new Error('sync');
      },
      () => Promise.reject(new Error('async')),
    ];
    for (const onError of failures) {
      const lithent = recorder({ onError });
      const router = lithent.connect(createMemoryRouter, [
        {
          id: 'home',
          path: '/',
          loader: () => {
            throw new Error('boom');
          },
          ErrorBoundary: Failure as never,
        },
      ]);
      const view = render(<RouterProvider router={router} />);
      await router.ready();
      await settled();
      expect(view.container.textContent).toBe('failed: boom');
      cleanup();
    }
    expect(logged.mock.calls.map(([e]) => (e as Error).message)).toEqual([
      'sync',
      'async',
    ]);
  });

  it('reports the error a server render sent along', async () => {
    const onError = vi.fn();
    const lithent = recorder({ onError });
    lithent.connect(createMemoryRouter, [{ id: 'home', path: '/' }], {
      hydrationData: {
        loaderData: {},
        errors: { home: { __type: 'Error', message: 'on the server' } },
      },
    });
    await settled();
    expect(onError).toHaveBeenCalledTimes(1);
    expect(eventsOf(lithent, 'navigation')[0].result).toBe('error');
  });
});

describe('privacy, limits, and teardown', () => {
  it('keeps no value of data, forms, tools, queries, or errors', async () => {
    const mark = 'M4RK';
    const bridge = createAgentBridge();
    const lithent = recorder({ bridge });
    registerAgentTool(bridge, {
      name: 'save',
      description: 'd',
      params: { text: { type: String } },
      run: () => ({ mark }),
    });
    let fetcher!: Fetcher;
    const Home = mount(() => {
      fetcher = useFetcher();
      return () => <p>{mark}</p>;
    });
    const router = lithent.connect(
      createMemoryRouter,
      [
        {
          id: 'home',
          path: '/',
          Component: Home as never,
          loader: async () => ({ mark }),
          action: async () => ({ mark }),
        },
        {
          id: 'fail',
          path: '/fail/:who',
          loader: () => {
            throw new Response(mark, { status: 500, statusText: 'Broken' });
          },
        },
        {
          id: 'odd',
          path: '/odd',
          loader: () => {
            throw { mark };
          },
        },
        {
          id: 'loop',
          path: '/loop',
          loader: ({ request }) => redirect(request.url),
        },
        {
          id: 'json',
          path: '/json',
          loader: () => JSON.parse(`${mark} is not JSON`),
        },
      ],
      { initialEntries: [`/?token=${mark}#${mark}`] }
    );
    render(<RouterProvider router={router} />);
    await router.ready();
    await submit(router, { note: mark }, { method: 'post' });
    await fetcher.submit({ note: mark }, { method: 'post', action: '/?index' });
    await fetcher.load(`/?q=${mark}`);
    await bridge.callTool('save', { text: mark, [mark]: mark });
    await bridge.callTool('jane@example.com', { text: mark });
    await router.navigate('/odd', { state: { mark } });
    await router.navigate('/fail/jane%40example.com?card=1');
    await router.navigate('/fail/010-1234-5678');
    await router.navigate('/fail/7');
    await router.navigate('/fail/%E0%A4%A'); // not valid encoding
    lithent.capture(new Error('sent to jane@example.com with Bearer abc.def'));
    await router.navigate(`/loop?token=${mark}`);
    expect(String(router.state.errors!.loop)).toContain(mark);
    await router.navigate('/json');
    const app = [
      `GET https://api.example.com/find?q=${mark}&mail=jane%40example.com: 500`,
      `GET /find#${mark}`,
      `no answer to find?q=${mark}`,
      `Bad JSON: Unexpected token 'M', "${mark} "Kim"" is not valid JSON`,
      `about jane%40example.com`,
    ];
    app.forEach(message => lithent.capture(new Error(message)));
    lithent.capture(new SyntaxError(`Cannot convert ${mark} to a BigInt`));

    const tape = JSON.stringify(lithent.captureTurnTrace());
    expect(tape).not.toContain(mark);
    expect(tape).not.toContain('jane');
    expect(tape).not.toContain('5678');
    expect(tape).not.toContain('abc.def');
    for (const kept of [
      '"token"',
      '"save"',
      '["text"]',
      '/fail/7',
      '/fail/[REDACTED]',
      'sent to [REDACTED] with [REDACTED]',
      'Too many redirects',
      '"SyntaxError"',
      'GET https://api.example.com/find 500',
      '"Error: GET /find"',
      '"Error: no answer to find"',
      'Bad JSON: Unexpected token … is not valid JSON',
    ])
      expect(tape).toContain(kept);
  });

  it.each([
    ['a data URL', `Cannot decode data:x;base64,${'iVBORw0K'.repeat(25000)}`],
    ['digits', '1'.repeat(200000)],
    ['text', 'not found '.repeat(20000)],
    ['quotes', `JSON ${'"'.repeat(200000)}`],
  ])('does not hold the page up for a long message: %s', (_name, message) => {
    const lithent = recorder();
    const before = performance.now();
    lithent.capture(new Error(message));
    expect(performance.now() - before).toBeLessThan(200);
    const [{ message: kept }] = eventsOf(lithent, 'error');
    expect(kept).toMatch(/^Error:/);
    expect(kept.length).toBeLessThanOrEqual(160);
  });

  it.each(['jane@example.com', '+82 10 1234 5678', 'Bearer abcdef0123456'])(
    'keeps no part of what the cut goes through: %s',
    secret => {
      const lithent = recorder();
      // Four masked words, so that the end of the cut text is on the tape.
      const fill = `${'a'.repeat(102)}@mail.example.com `.repeat(4);
      lithent.capture(new Error(`${fill}${secret} ${fill}`));
      const [{ message }] = eventsOf(lithent, 'error');
      expect(message).toMatch(/^Error: (\[REDACTED\] ?){4}(Bearer)?…$/);
    }
  );

  it('discards the oldest events beyond maxEvents', async () => {
    const lithent = recorder({ maxEvents: 3 });
    const router = lithent.connect(createMemoryRouter, [
      { id: 'home', path: '/' },
      { id: 'page', path: '/:page' },
    ]);
    for (const page of ['a', 'b', 'c', 'd']) await router.navigate(`/${page}`);
    const trace = lithent.captureTurnTrace();
    expect(trace.droppedEvents).toBe(2);
    expect(trace.events.map(e => 'path' in e && e.path)).toEqual([
      '/b',
      '/c',
      '/d',
    ]);
    lithent.clear();
    expect(lithent.captureTurnTrace()).toEqual({ events: [] });
  });

  it('does not change a tape after its export', async () => {
    const answer = deferred<string>();
    const lithent = recorder();
    const router = lithent.connect(createMemoryRouter, [
      { id: 'home', path: '/', loader: () => answer.promise },
    ]);
    const early = lithent.captureTurnTrace();
    answer.resolve('x');
    await router.ready();
    expect(eventsOf(lithent, 'loader')[0].result).toBe('ok');
    expect(early.events.every(e => !('result' in e))).toBe(true);
  });

  it('works next to the adapter for development', async () => {
    const bridge = createAgentBridge();
    const { callTool } = bridge;
    registerAgentTool(bridge, {
      name: 'go',
      description: 'd',
      run: () => router.navigate('/b'),
    });
    const lithent = recorder({ bridge });
    const router = lithent.connect(createMemoryRouter, [
      { id: 'a', path: '/' },
      { id: 'b', path: '/b', loader: async () => 'b' },
    ]);
    render(<RouterProvider router={router} />);
    const dev = connectLithentAxtape({ router, bridge });
    expect((await dev.callSemanticAction('go')).result.ok).toBe(true);
    expect((await dev.adapter.waitForStable(1_000)).settled).toBe(true);
    expect(eventsOf(lithent, 'agentAction')[0]).toMatchObject({
      tool: 'go',
      result: 'ok',
    });
    lithent.dispose();
    await router.navigate('/');
    expect((await dev.adapter.waitForStable(1_000)).settled).toBe(true);
    dev.dispose();
    expect(bridge.callTool).toBe(callTool);
  });

  it('ends what was running when a router is disposed', async () => {
    const lithent = recorder();
    let fetcher!: Fetcher;
    const Home = mount(() => {
      fetcher = useFetcher();
      return () => <p>{fetcher.state}</p>;
    });
    const never = deferred<string>();
    const router = lithent.connect(createMemoryRouter, [
      { id: 'home', path: '/', Component: Home as never },
      { id: 'slow', path: '/slow', loader: () => never.promise },
    ]);
    render(<RouterProvider router={router} />);
    await router.ready();
    void fetcher.load('/slow');
    void router.navigate('/slow');
    router.dispose();
    never.resolve('late');
    await settled();
    expect(
      lithent
        .captureTurnTrace()
        .events.map(e => [e.kind, 'result' in e && e.result])
    ).toEqual([
      ['navigation', 'ok'],
      ['fetcher', 'aborted'],
      ['loader', 'aborted'],
      ['navigation', 'aborted'],
      ['loader', 'aborted'],
    ]);
  });

  it('keeps its own failure away from the router', async () => {
    const failed = vi.spyOn(console, 'error').mockImplementation(() => {});
    const lithent = recorder();
    const router = lithent.connect(createMemoryRouter, [
      { id: 'home', path: '/' },
      { id: 'page', path: '/page', loader: async () => 'data' },
    ]);
    await router.ready();
    vi.spyOn(URLSearchParams.prototype, 'keys').mockImplementation(() => {
      throw new Error('broken');
    });
    await router.navigate('/page');
    expect(router.state.loaderData).toEqual({ page: 'data' });
    expect(failed).toHaveBeenCalled();
  });

  it('records several routers and stops at dispose', async () => {
    const onError = vi.fn();
    const lithent = recorder({ onError });
    const loader = vi.fn(() => 'data');
    const routes = (id: string): RouteObject[] => [
      { id: `${id}-home`, path: '/' },
      { id: `${id}-page`, path: '/page', loader },
      {
        id: `${id}-bad`,
        path: '/bad',
        loader: () => {
          throw new Error('bad');
        },
      },
    ];
    const one = lithent.connect(createMemoryRouter, routes('one'));
    const two = lithent.connect(createMemoryRouter, routes('two'));
    await one.navigate('/page');
    await two.navigate('/page');
    expect(eventsOf(lithent, 'loader').map(e => e.route)).toEqual([
      'one-page',
      'two-page',
    ]);
    const before = lithent.captureTurnTrace();
    lithent.dispose();
    lithent.dispose();
    await one.navigate('/');
    await one.navigate('/page');
    await two.navigate('/bad');
    window.dispatchEvent(new Event('scroll'));
    lithent.capture(new Error('late'));
    await settled();
    expect(loader).toHaveBeenCalledTimes(3);
    expect(two.state.errors).toBeTruthy();
    expect(onError).not.toHaveBeenCalled();
    expect(lithent.captureTurnTrace()).toEqual(before);
    // A router made after that works, unrecorded.
    const late = lithent.connect(createMemoryRouter, routes('late'));
    await late.navigate('/page');
    expect(late.state.loaderData).toEqual({ 'late-page': 'data' });
    expect(lithent.captureTurnTrace()).toEqual(before);
  });
});
