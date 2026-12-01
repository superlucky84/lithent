import { describe, expect, it, vi } from 'vitest';
import * as core from 'lithent';
import { mount } from 'lithent';
import {
  createBrowserRouter,
  createMemoryRouter,
  data,
  isRouteErrorResponse,
  redirect,
} from '../index';
import type { RouteObject, Router, RouterState } from '../index';

const deferred = <T = unknown>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

const idle = (router: Router) =>
  new Promise<RouterState>(resolve => {
    if (router.state.navigation.state === 'idle' && router.state.initialized) {
      return resolve(router.state);
    }
    const stop = router.subscribe(state => {
      if (state.navigation.state === 'idle' && state.initialized) {
        stop();
        resolve(state);
      }
    });
  });

const flush = () => new Promise(resolve => setTimeout(resolve, 0));

const C = mount(() => () => null);

it('runs on the core the env asks for', () => {
  expect('deferRender' in core).toBe(process.env.LITHENT_CORE === 'concurrent');
});

describe('createRouter: first location', () => {
  it('runs the loaders of the first location and is initialized after them', async () => {
    const calls: string[] = [];
    const routes: RouteObject[] = [
      {
        path: '/',
        loader: () => (calls.push('root'), 'root-data'),
        children: [
          {
            path: 'posts/:id',
            loader: ({ params, request }) => {
              calls.push(`post ${params.id} ${new URL(request.url).pathname}`);
              return { id: params.id };
            },
          },
        ],
      },
    ];
    const router = createMemoryRouter(routes, { initialEntries: ['/posts/7'] });
    expect(router.state.initialized).toBe(false);
    const state = await idle(router);
    expect(calls.sort()).toEqual(['post 7 /posts/7', 'root']);
    expect(state.loaderData).toEqual({ '0': 'root-data', '0-0': { id: '7' } });
    expect(state.matches.map(m => m.route.id)).toEqual(['0', '0-0']);
    expect(state.historyAction).toBe('POP');
  });

  it('with hydration data runs no loader', async () => {
    const loader = vi.fn(() => 'x');
    const router = createMemoryRouter([{ path: '/', id: 'root', loader }], {
      hydrationData: { loaderData: { root: 'from-server' } },
    });
    expect(router.state.initialized).toBe(true);
    await router.ready();
    expect(loader).not.toHaveBeenCalled();
    expect(router.state.loaderData).toEqual({ root: 'from-server' });
  });

  it('without loaders or lazy modules is initialized at once', () => {
    const router = createMemoryRouter([{ path: '/', Component: C }]);
    expect(router.state.initialized).toBe(true);
  });

  it('gives ids from positions, keeps given ones, and refuses duplicates', () => {
    const router = createMemoryRouter([
      { path: '/', children: [{ path: 'a' }, { id: 'b', path: 'b' }] },
    ]);
    expect(router.routes[0].id).toBe('0');
    expect(router.routes[0].children!.map(r => r.id)).toEqual(['0-0', 'b']);
    expect(() =>
      createMemoryRouter([
        { id: 'x', path: '/' },
        { id: 'x', path: '/y' },
      ])
    ).toThrow('Duplicate route id "x"');
  });
});

describe('createRouter: navigation', () => {
  const setup = () => {
    const calls: string[] = [];
    const routes: RouteObject[] = [
      {
        path: '/',
        id: 'root',
        loader: () => (calls.push('root'), 'root'),
        children: [
          {
            index: true,
            id: 'home',
            loader: () => (calls.push('home'), 'home'),
          },
          {
            path: ':category',
            id: 'category',
            loader: ({ params }) => (
              calls.push(`category ${params.category}`), params.category
            ),
            children: [
              {
                path: ':recipe',
                id: 'recipe',
                loader: ({ params }) => (
                  calls.push(`recipe ${params.recipe}`), params.recipe
                ),
              },
            ],
          },
        ],
      },
    ];
    const router = createMemoryRouter(routes);
    return { router, calls };
  };

  it('shows loading at once, keeps the old location until the loaders finish', async () => {
    const { router, calls } = setup();
    await idle(router);
    calls.length = 0;
    const states: string[] = [];
    router.subscribe(s =>
      states.push(`${s.navigation.state} ${s.location.pathname}`)
    );
    const done = router.navigate('/pasta');
    expect(states).toEqual(['loading /']);
    await done;
    expect(states).toEqual(['loading /', 'idle /pasta']);
    expect(router.state.historyAction).toBe('PUSH');
    // The root stays: only the new route's loader runs.
    expect(calls).toEqual(['category pasta']);
    expect(router.state.loaderData).toEqual({
      root: 'root',
      category: 'pasta',
    });
  });

  it('reruns a route whose params changed, every route when the search changed or the URL is the same', async () => {
    const { router, calls } = setup();
    await idle(router);
    await router.navigate('/pasta/carbonara');
    calls.length = 0;
    await router.navigate('/pasta/amatriciana');
    expect(calls).toEqual(['recipe amatriciana']);
    calls.length = 0;
    await router.navigate('/soups/miso');
    expect(calls.sort()).toEqual(['category soups', 'recipe miso']);
    calls.length = 0;
    await router.navigate('/soups/miso?q=1');
    expect(calls.sort()).toEqual(['category soups', 'recipe miso', 'root']);
    calls.length = 0;
    await router.navigate('/soups/miso?q=1');
    expect(calls.sort()).toEqual(['category soups', 'recipe miso', 'root']);
    expect(router.state.historyAction).toBe('REPLACE');
  });

  it('a newer navigation aborts the older one, which is dropped', async () => {
    const slow = deferred();
    let signal: AbortSignal | undefined;
    const router = createMemoryRouter([
      {
        path: '/',
        children: [
          {
            path: 'slow',
            loader: ({ request }) => ((signal = request.signal), slow.promise),
          },
          { path: 'fast', loader: () => 'fast' },
        ],
      },
    ]);
    const first = router.navigate('/slow');
    await flush();
    const second = router.navigate('/fast');
    expect(signal!.aborted).toBe(true);
    await second;
    slow.resolve('late');
    await first;
    expect(router.state.location.pathname).toBe('/fast');
    expect(router.state.loaderData['0-0']).toBeUndefined();
  });

  it('a hash change alone commits without loaders', async () => {
    const { router, calls } = setup();
    await idle(router);
    calls.length = 0;
    await router.navigate('/#top');
    expect(calls).toEqual([]);
    expect(router.state.location.hash).toBe('#top');
  });

  it('goes back and forward with POP, running what the location needs', async () => {
    const { router, calls } = setup();
    await idle(router);
    await router.navigate('/pasta');
    await router.navigate('/soups');
    calls.length = 0;
    router.navigate(-1);
    const back = await idle(router);
    expect(back.location.pathname).toBe('/pasta');
    expect(back.historyAction).toBe('POP');
    expect(calls).toEqual(['category pasta']);
  });

  it('resolves relative paths from the current location', async () => {
    const { router } = setup();
    await idle(router);
    await router.navigate('/pasta/carbonara');
    await router.navigate('../soups');
    expect(router.state.location.pathname).toBe('/pasta/soups');
    await router.navigate('miso');
    expect(router.state.location.pathname).toBe('/pasta/soups/miso');
  });

  it('keeps the navigation state on the location', async () => {
    const { router } = setup();
    await idle(router);
    await router.navigate('/pasta', { state: { from: 'home' } });
    expect(router.state.location.state).toEqual({ from: 'home' });
    expect(router.state.location.key).not.toBe('default');
  });
});

describe('createRouter: redirects, errors and data()', () => {
  it('follows a redirect; a push stays a push so the page before stays in the history', async () => {
    const router = createMemoryRouter([
      {
        path: '/',
        children: [
          { path: 'old', loader: () => redirect('/new') },
          {
            path: 'thrown',
            loader: () => {
              throw redirect('/new?from=thrown');
            },
          },
          { path: 'new', loader: () => 'new' },
        ],
      },
    ]);
    await router.navigate('/old');
    expect(router.state.location.pathname).toBe('/new');
    expect(router.state.historyAction).toBe('PUSH');
    router.navigate(-1);
    expect((await idle(router)).location.pathname).toBe('/');
    await router.navigate('/thrown');
    expect(router.state.location.search).toBe('?from=thrown');
  });

  it('a redirect to a path in the app stays under the basename', async () => {
    const router = createMemoryRouter(
      [
        {
          path: '/',
          children: [
            { path: 'old', loader: () => redirect('/new') },
            { path: 'new', loader: () => 'new' },
          ],
        },
      ],
      { basename: '/app', initialEntries: ['/app'] }
    );
    await router.navigate('/old');
    expect(router.state.location.pathname).toBe('/app/new');
    expect(router.state.loaderData['0-1']).toBe('new');
  });

  it('stops a redirect loop with an error', async () => {
    const router = createMemoryRouter([
      {
        path: '/',
        ErrorBoundary: C,
        children: [{ path: 'loop', loader: () => redirect('/loop') }],
      },
    ]);
    await router.navigate('/loop');
    const errors = router.state.errors!;
    expect(String(errors['0'])).toContain('Too many redirects');
  });

  it('gives a loader error to the nearest route with an error view, or the root', async () => {
    const boom = new Error('boom');
    const router = createMemoryRouter([
      {
        path: '/',
        id: 'root',
        children: [
          {
            path: 'a',
            id: 'a',
            ErrorBoundary: C,
            children: [
              {
                path: 'b',
                id: 'b',
                loader: () => {
                  throw boom;
                },
              },
            ],
          },
          {
            path: 'c',
            id: 'c',
            loader: () => {
              throw boom;
            },
          },
        ],
      },
    ]);
    await router.navigate('/a/b');
    expect(router.state.errors).toEqual({ a: boom });
    await router.navigate('/c');
    expect(router.state.errors).toEqual({ root: boom });
    await router.navigate('/a');
    expect(router.state.errors).toBe(null);
  });

  it('returns data() as loader data and turns a thrown data() into an error response', async () => {
    const router = createMemoryRouter([
      {
        path: '/',
        id: 'root',
        ErrorBoundary: C,
        children: [
          {
            path: 'ok',
            id: 'ok',
            loader: () => data({ n: 1 }, { status: 201 }),
          },
          {
            path: 'missing',
            id: 'missing',
            loader: () => {
              throw data('no such recipe', 404);
            },
          },
          {
            path: 'json',
            id: 'json',
            loader: () =>
              new Response(JSON.stringify({ n: 2 }), {
                headers: { 'Content-Type': 'application/json' },
              }),
          },
        ],
      },
    ]);
    await router.navigate('/ok');
    expect(router.state.loaderData.ok).toEqual({ n: 1 });
    await router.navigate('/json');
    expect(router.state.loaderData.json).toEqual({ n: 2 });
    await router.navigate('/missing');
    const error = router.state.errors!.root;
    expect(isRouteErrorResponse(error)).toBe(true);
    expect(error).toMatchObject({ status: 404, data: 'no such recipe' });
  });

  it('a path that matches nothing is a 404 on the root route', async () => {
    const router = createMemoryRouter([
      { path: '/', id: 'root', children: [{ path: 'a', Component: C }] },
    ]);
    await router.navigate('/nowhere');
    expect(router.state.matches.map(m => m.route.id)).toEqual(['root']);
    const error = router.state.errors!.root;
    expect(isRouteErrorResponse(error) && error.status).toBe(404);
    expect(router.state.location.pathname).toBe('/nowhere');
  });
});

describe('createRouter: lazy routes', () => {
  it('loads the matched modules in parallel and fills the routes in', async () => {
    const started: string[] = [];
    const parent = deferred<{ loader: () => string }>();
    const child = deferred<{ default: typeof C; loader: () => string }>();
    const router = createMemoryRouter(
      [
        {
          path: '/',
          id: 'root',
          lazy: () => (started.push('root'), parent.promise),
          children: [
            {
              path: 'x',
              id: 'x',
              lazy: () => (started.push('x'), child.promise),
            },
          ],
        },
      ],
      { initialEntries: ['/x'] }
    );
    await flush();
    expect(started.sort()).toEqual(['root', 'x']);
    const Page = mount(() => () => null);
    child.resolve({ default: Page, loader: () => 'x-data' });
    parent.resolve({ loader: () => 'root-data' });
    const state = await idle(router);
    expect(state.loaderData).toEqual({ root: 'root-data', x: 'x-data' });
    expect(router.routes[0].children![0].Component).toBe(Page);
    expect(router.routes[0].lazy).toBeUndefined();
  });

  it('a module that fails to load is an error above it', async () => {
    const failure = new Error('chunk');
    const router = createMemoryRouter([
      {
        path: '/',
        id: 'root',
        ErrorBoundary: C,
        children: [{ path: 'x', id: 'x', lazy: () => Promise.reject(failure) }],
      },
    ]);
    await router.navigate('/x');
    expect(router.state.errors).toEqual({ root: failure });
  });
});

describe('createRouter: basename and the browser history', () => {
  it('matches under the basename, writes it into hrefs, and 404s outside it', async () => {
    const router = createMemoryRouter(
      [
        {
          path: '/',
          id: 'root',
          children: [{ path: 'a', id: 'a', Component: C }],
        },
      ],
      { basename: '/app/', initialEntries: ['/app/a'] }
    );
    expect(router.basename).toBe('/app');
    expect(router.state.matches.map(m => m.route.id)).toEqual(['root', 'a']);
    expect(router.createHref('/')).toBe('/app');
    expect(router.createHref('/a?x=1#h')).toBe('/app/a?x=1#h');
    await router.navigate('/');
    expect(router.state.location.pathname).toBe('/app');
    const outside = createMemoryRouter([{ path: '/', id: 'root' }], {
      basename: '/app',
      initialEntries: ['/other'],
    });
    expect(isRouteErrorResponse(outside.state.errors!.root)).toBe(true);
  });

  it('uses pushState, replaceState and popstate', async () => {
    window.history.replaceState(null, '', '/');
    const router = createBrowserRouter([
      {
        path: '/',
        children: [
          { path: 'a', Component: C },
          { path: 'b', Component: C },
        ],
      },
    ]);
    await router.navigate('/a', { state: { n: 1 } });
    expect(window.location.pathname).toBe('/a');
    expect(window.history.state.usr).toEqual({ n: 1 });
    await router.navigate('/b', { replace: true });
    expect(window.location.pathname).toBe('/b');
    window.history.back();
    await new Promise(resolve =>
      window.addEventListener('popstate', resolve, { once: true })
    );
    await idle(router);
    expect(router.state.location.pathname).toBe('/');
    expect(router.state.historyAction).toBe('POP');
    router.dispose();
  });

  it('stops listening once disposed', async () => {
    window.history.replaceState(null, '', '/');
    const router = createBrowserRouter([
      { path: '/', children: [{ path: 'a', Component: C }] },
    ]);
    await router.navigate('/a');
    router.dispose();
    window.history.back();
    await new Promise(resolve =>
      window.addEventListener('popstate', resolve, { once: true })
    );
    await flush();
    expect(router.state.location.pathname).toBe('/a');
  });
});
