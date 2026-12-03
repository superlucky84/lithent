import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as core from 'lithent';
import { h, mount, mountCallback, nextTick, render } from 'lithent';
import { renderToString } from 'lithent/ssr';
import {
  Link,
  RouterProvider,
  createMemoryRouter,
  redirect,
  useNavigate,
  useNavigation,
  useParams,
} from '../index';
import type {
  RouteErrorBoundaryProps,
  RouteObject,
  RouteProps,
  Router,
  RouterState,
} from '../index';
import {
  StaticRouterProvider,
  createStaticHandler,
  serializeHydrationData,
} from '../server';
import type { StaticHandlerContext } from '../server';

// Phase 8 edge cases (docs/router IMPLEMENT). Where React Router defines the
// behavior, the expectation is React Router's (8.5.3).

const deferred = <T = unknown,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(res => (resolve = res));
  return { promise, resolve };
};

const idle = (router: Router) =>
  new Promise<RouterState>(resolve => {
    const done = (state: RouterState) =>
      state.navigation.state === 'idle' && state.initialized;
    if (done(router.state)) return resolve(router.state);
    const stop = router.subscribe(state => {
      if (done(state)) {
        stop();
        resolve(state);
      }
    });
  });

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

const show = async (router: Router) => {
  await router.ready();
  const host = document.createElement('div');
  document.body.appendChild(host);
  const unmount = render(<RouterProvider router={router} />, host);
  let mounted = true;
  const stop = () => {
    if (!mounted) return;
    mounted = false;
    unmount();
    host.remove();
  };
  cleanups.push(() => {
    stop();
    router.dispose();
  });
  await settle();
  return { host, unmount: stop };
};

const click = (element: Element) =>
  element.dispatchEvent(
    new MouseEvent('click', { bubbles: true, cancelable: true, button: 0 })
  );

it('runs on the core the env asks for', () => {
  expect('deferRender' in core).toBe(process.env.LITHENT_CORE === 'concurrent');
});

/** Routes whose loaders record their params, and a request log. */
const recording = () => {
  const calls: string[] = [];
  const urls: string[] = [];
  const routes: RouteObject[] = [
    {
      path: '/',
      id: 'root',
      loader: () => (calls.push('root'), 'root'),
      children: [
        {
          path: ':category',
          id: 'category',
          loader: ({ params, request }) => {
            calls.push(`category ${params.category}`);
            urls.push(new URL(request.url).pathname);
            return params.category;
          },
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
  return { routes, calls, urls };
};

describe('addresses', () => {
  it('decodes params for loaders; an encoded slash stays inside its param', async () => {
    const { routes, urls } = recording();
    const router = createMemoryRouter(routes, {
      initialEntries: ['/caf%C3%A9/a%2Fb'],
    });
    let state = await idle(router);
    expect(state.matches[2].params).toEqual({
      category: 'café',
      recipe: 'a/b',
    });
    expect(state.loaderData).toMatchObject({ category: 'café', recipe: 'a/b' });
    await router.navigate('/thé/x y');
    state = await idle(router);
    expect(state.loaderData).toMatchObject({ category: 'thé', recipe: 'x y' });
    // The request carries the URL encoded, as a browser sends it.
    expect(urls).toEqual(['/caf%C3%A9/a%2Fb', '/th%C3%A9/x%20y']);
  });

  it('a trailing slash matches the same routes, and relative paths start from it', async () => {
    const { routes } = recording();
    const router = createMemoryRouter(routes, { initialEntries: ['/pasta/'] });
    const state = await idle(router);
    expect(state.matches.map(m => m.route.id)).toEqual(['root', 'category']);
    expect(state.loaderData.category).toBe('pasta');
    expect(router.createHref('carbonara')).toBe('/pasta/carbonara');
  });

  it('basename: a segment boundary, any case; paths in the app get it', async () => {
    const { routes } = recording();
    const outside = createMemoryRouter(routes, {
      basename: '/app',
      initialEntries: ['/apple'],
    });
    expect((await idle(outside)).errors).toMatchObject({
      root: { status: 404 },
    });
    const router = createMemoryRouter(routes, {
      basename: '/app',
      initialEntries: ['/APP/pasta'],
    });
    expect((await idle(router)).loaderData.category).toBe('pasta');
    expect(router.createHref('/soups')).toBe('/app/soups');
    await router.navigate('/soups');
    const state = await idle(router);
    expect(state.location.pathname).toBe('/app/soups');
    expect(state.loaderData.category).toBe('soups');
  });
});

describe('the same URL and the hash (React Router rules)', () => {
  it('navigating to the URL on screen replaces it and runs every loader again', async () => {
    const { routes, calls } = recording();
    const router = createMemoryRouter(routes, {
      initialEntries: ['/', '/pasta/carbonara'],
      initialIndex: 1,
    });
    await idle(router);
    calls.length = 0;
    await router.navigate('/pasta/carbonara');
    const state = await idle(router);
    expect(state.historyAction).toBe('REPLACE');
    expect(calls.sort()).toEqual([
      'category pasta',
      'recipe carbonara',
      'root',
    ]);
    // No second entry: one step back is the page before.
    await router.navigate(-1);
    expect((await idle(router)).location.pathname).toBe('/');
  });

  it('a new or the same hash commits without loaders; dropping the hash runs them', async () => {
    const { routes, calls } = recording();
    const router = createMemoryRouter(routes, { initialEntries: ['/pasta'] });
    await idle(router);
    calls.length = 0;

    await router.navigate('#top');
    let state = await idle(router);
    expect([state.location.hash, state.historyAction]).toEqual([
      '#top',
      'PUSH',
    ]);
    await router.navigate('#top');
    state = await idle(router);
    expect([state.location.hash, state.historyAction]).toEqual([
      '#top',
      'REPLACE',
    ]);
    expect(calls).toEqual([]);

    // /pasta#top → /pasta is not a hash change (isHashChangeOnly).
    await router.navigate('/pasta');
    state = await idle(router);
    expect(state.location.hash).toBe('');
    expect(calls.sort()).toEqual(['category pasta', 'root']);

    // A changed search with the same hash runs the loaders.
    calls.length = 0;
    await router.navigate('/pasta?sort=new#top');
    await idle(router);
    expect(calls.sort()).toEqual(['category pasta', 'root']);
  });
});

describe('several navigations', () => {
  it('quick ones in a row: only the last commits, the others are aborted', async () => {
    const waits = new Map<string, ReturnType<typeof deferred<string>>>();
    const signals = new Map<string, AbortSignal>();
    const router = createMemoryRouter([
      {
        path: '/:page',
        id: 'page',
        loader: ({ params, request }) => {
          const wait = deferred<string>();
          waits.set(params.page!, wait);
          signals.set(params.page!, request.signal);
          return wait.promise;
        },
      },
      { path: '/', id: 'home' },
    ]);
    await idle(router);
    const committed: string[] = [];
    router.subscribe(state => {
      if (state.navigation.state === 'idle') {
        committed.push(state.location.pathname);
      }
    });
    router.navigate('/a');
    router.navigate('/b');
    router.navigate('/c');
    await Promise.resolve();
    // Finished out of order: only c may land.
    waits.get('c')!.resolve('C');
    waits.get('a')!.resolve('A');
    waits.get('b')!.resolve('B');
    const state = await idle(router);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(committed).toEqual(['/c']);
    expect(state.loaderData).toEqual({ page: 'C' });
    expect([signals.get('a')!.aborted, signals.get('b')!.aborted]).toEqual([
      true,
      true,
    ]);
    expect(signals.get('c')!.aborted).toBe(false);
  });

  it('a navigation started before the first load finished replaces it', async () => {
    const first = deferred<string>();
    const router = createMemoryRouter(
      [
        { path: '/', id: 'home', loader: () => first.promise },
        { path: '/b', id: 'b', loader: () => 'b' },
      ],
      { initialEntries: ['/'] }
    );
    expect(router.state.initialized).toBe(false);
    await router.navigate('/b');
    first.resolve('late');
    const state = await idle(router);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(state.location.pathname).toBe('/b');
    expect(router.state.loaderData).toEqual({ b: 'b' });
  });

  it('a loader that redirects to itself stops with an error', async () => {
    const router = createMemoryRouter([
      { path: '/', id: 'home' },
      { path: '/loop', id: 'loop', loader: () => redirect('/loop') },
    ]);
    await idle(router);
    await router.navigate('/loop');
    const state = await idle(router);
    expect(String((state.errors as Record<string, Error>).loop)).toMatch(
      /Too many redirects/
    );
  });
});

describe('loader results', () => {
  it('a thrown value that is not an Error reaches the error view as it is', async () => {
    for (const value of ['boom', { code: 7 }, null]) {
      const router = createMemoryRouter([
        {
          path: '/',
          id: 'root',
          ErrorBoundary: () => null,
          loader: () => {
            throw value;
          },
        },
      ]);
      const state = await idle(router);
      expect(state.errors).toEqual({ root: value });
    }
  });

  it('undefined is data: kept for routes not run again, and drawn as undefined', async () => {
    const calls: string[] = [];
    const router = createMemoryRouter(
      [
        {
          path: '/',
          id: 'root',
          loader: () => {
            calls.push('root');
          },
          children: [{ path: ':page', id: 'page', loader: () => 'page' }],
        },
      ],
      { initialEntries: ['/a'] }
    );
    let state = await idle(router);
    expect('root' in state.loaderData).toBe(true);
    expect(state.loaderData.root).toBeUndefined();
    await router.navigate('/b');
    state = await idle(router);
    expect(calls).toEqual(['root']);
    expect('root' in state.loaderData).toBe(true);
  });

  it('a route without data, after its loader failed, loads again under a new child (isNewLoader)', async () => {
    let fail = true;
    const calls: string[] = [];
    const router = createMemoryRouter(
      [
        {
          path: '/',
          id: 'root',
          ErrorBoundary: () => null,
          children: [
            {
              path: ':category',
              id: 'category',
              loader: ({ params }) => {
                calls.push(`category ${params.category}`);
                if (fail) throw new Error('down');
                return params.category;
              },
              children: [{ path: ':recipe', id: 'recipe', loader: () => 'r' }],
            },
          ],
        },
      ],
      { initialEntries: ['/pasta/a'] }
    );
    let state = await idle(router);
    expect(Object.keys(state.errors || {})).toEqual(['root']);
    fail = false;
    await router.navigate('/pasta/b');
    state = await idle(router);
    expect(calls).toEqual(['category pasta', 'category pasta']);
    expect(state.errors).toBe(null);
    expect(state.loaderData).toEqual({ category: 'pasta', recipe: 'r' });
  });
});

describe('components at the edges', () => {
  it('a Link to the page on screen replaces it (React Router)', async () => {
    const Page = mount(() => () => <Link to="/same">again</Link>);
    const router = createMemoryRouter(
      [
        { path: '/', Component: Page },
        { path: '/same', Component: Page },
      ],
      { initialEntries: ['/', '/same'], initialIndex: 1 }
    );
    const { host } = await show(router);
    click(host.querySelector('a')!);
    await settle();
    expect(router.state.historyAction).toBe('REPLACE');
    await router.navigate(-1);
    await settle();
    expect(router.state.location.pathname).toBe('/');
  });

  it('render errors that are not Errors reach the route error view', async () => {
    for (const value of ['render-boom', { code: 9 }]) {
      const seen: unknown[] = [];
      const View = mount<RouteErrorBoundaryProps>((_r, props) => {
        seen.push(props.error);
        return () => <p>error view</p>;
      });
      const Page = mount(() => () => {
        throw value;
      });
      const router = createMemoryRouter([
        { path: '/', Component: Page, ErrorBoundary: View },
      ]);
      const { host, unmount } = await show(router);
      expect(host.textContent).toBe('error view');
      expect(seen).toEqual([value]);
      expect(thrown).toEqual([]);
      unmount();
      router.dispose();
    }
  });

  it('unmounting the provider in the middle of a navigation: the router finishes, nothing is drawn or thrown', async () => {
    const wait = deferred<string>();
    const Page = mount<RouteProps<() => string>>(() => props => (
      <p>{props.loaderData}</p>
    ));
    const router = createMemoryRouter([
      { path: '/', Component: Page, loader: () => 'home' },
      { path: '/slow', Component: Page, loader: () => wait.promise },
    ]);
    const { host, unmount } = await show(router);
    expect(host.textContent).toBe('home');
    const done = router.navigate('/slow');
    unmount();
    wait.resolve('slow');
    await done;
    await settle();
    expect(router.state.location.pathname).toBe('/slow');
    expect(host.textContent).toBe('');
    expect(thrown).toEqual([]);
  });

  it('a page that navigates while it unmounts: the newer navigation wins and is drawn', async () => {
    const Leaving = mount(() => {
      const navigate = useNavigate();
      mountCallback(() => () => {
        navigate('/after');
      });
      return () => <p>leaving</p>;
    });
    const Shown = mount(() => {
      const params = useParams();
      return () => <p>{params.value.page}</p>;
    });
    const router = createMemoryRouter([
      { path: '/', Component: Leaving },
      { path: '/:page', Component: Shown, loader: () => null },
    ]);
    const { host } = await show(router);
    await router.navigate('/next');
    await settle();
    expect(router.state.location.pathname).toBe('/after');
    expect(host.textContent).toBe('after');
    expect(thrown).toEqual([]);
  });
});

describe('read functions between setup and mount (RQ-17)', () => {
  it('a navigation that starts after a component read the state, before it mounted, still reaches it', async () => {
    const wait = deferred<string>();
    // Navigates as soon as it mounts, like a redirecting component.
    const Redirect = mount(() => {
      const navigate = useNavigate();
      mountCallback(() => {
        navigate('/slow');
      });
      return () => null;
    });
    const Status = mount(() => {
      const navigation = useNavigation();
      return () => <i>{navigation.value.state}</i>;
    });
    const Page = mount(() => () => (
      <div>
        <Redirect />
        <Status />
      </div>
    ));
    const router = createMemoryRouter([
      { path: '/', Component: Page },
      { path: '/slow', Component: Page, loader: () => wait.promise },
    ]);
    const { host } = await show(router);
    expect(router.state.navigation.state).toBe('loading');
    expect(host.querySelector('i')!.textContent).toBe('loading');
    wait.resolve('done');
    await settle();
    expect(host.querySelector('i')!.textContent).toBe('idle');
  });
});

describe('undefined loader data through the server and hydration', () => {
  it('serializes, hydrates without running the loader, and draws the same page', async () => {
    const calls: string[] = [];
    const Page = mount<RouteProps>(() => props => (
      <p>{String(props.loaderData)}</p>
    ));
    const routes = (): RouteObject[] => [
      {
        path: '/',
        id: 'root',
        Component: Page,
        loader: () => {
          calls.push('loader');
        },
      },
    ];
    const context = (await createStaticHandler(routes()).query(
      new Request('http://localhost/')
    )) as StaticHandlerContext;
    const html = renderToString(<StaticRouterProvider context={context} />);
    expect(html).toBe('<p>undefined</p>');
    const data = JSON.parse(serializeHydrationData(context));
    calls.length = 0;
    const router = createMemoryRouter(routes(), { hydrationData: data });
    expect(router.state.initialized).toBe(true);
    const { host } = await show(router);
    expect(host.innerHTML).toBe('<p>undefined</p>');
    expect(calls).toEqual([]);
  });
});
