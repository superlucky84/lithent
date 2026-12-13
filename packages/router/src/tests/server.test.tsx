import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as core from 'lithent';
import { h, mount, nextTick } from 'lithent';
import { hydration, renderToString } from 'lithent/ssr';
import {
  Link,
  Outlet,
  RouterProvider,
  ScrollRestoration,
  createMemoryRouter,
  data,
  isRouteErrorResponse,
  redirect,
  useLocation,
  useParams,
  useRouteLoaderData,
} from '../index';
import type {
  RouteErrorBoundaryProps,
  RouteObject,
  RouteProps,
} from '../index';
import {
  StaticRouterProvider,
  createStaticHandler,
  serializeHydrationData,
} from '../server';
import type { StaticHandlerContext } from '../server';

let thrown: unknown[];
let cleanups: (() => void)[];
const realQueueMicrotask = globalThis.queueMicrotask;
const realScrollTo = window.scrollTo;
beforeEach(() => {
  thrown = [];
  cleanups = [];
  // jsdom does not scroll; ScrollRestoration in the hydrated page calls this.
  window.scrollTo = (() => {}) as typeof window.scrollTo;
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
  window.scrollTo = realScrollTo;
});
const settle = async () => {
  for (let i = 0; i < 8; i++) {
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};
const request = (path: string) => new Request(`http://localhost${path}`);
const query = async (
  routes: RouteObject[],
  path: string,
  basename?: string
) => {
  const result = await createStaticHandler(routes, { basename }).query(
    request(path)
  );
  if (result instanceof Response) throw new Error('unexpected redirect');
  return result;
};
const html = (context: StaticHandlerContext) =>
  renderToString(h(StaticRouterProvider as never, { context }));

const ErrorView = mount<RouteErrorBoundaryProps>(() => ({ error }) => (
  <em>
    {isRouteErrorResponse(error) ? `${error.status}` : (error as Error).message}
  </em>
));

const loaderCalls: string[] = [];
const Recipe = mount<RouteProps>(() => {
  const params = useParams();
  const location = useLocation();
  const root = useRouteLoaderData<string>('root');
  return props => (
    <article>
      <h1>{String(props.loaderData)}</h1>
      <i>
        {params.value.recipe} {location.value.pathname} {root.value}
      </i>
      <Link to="..">back</Link>
    </article>
  );
});
const routes: RouteObject[] = [
  {
    path: '/',
    id: 'root',
    loader: () => (loaderCalls.push('root'), 'root-data'),
    ErrorBoundary: ErrorView,
    Component: mount(() => () => (
      <main>
        <ScrollRestoration nonce="n0nce" />
        <Outlet />
      </main>
    )),
    children: [
      {
        path: ':category/:recipe',
        loader: ({ params }) => {
          loaderCalls.push(`recipe ${params.recipe}`);
          if (params.recipe === 'missing') throw data(null, 404);
          if (params.recipe === 'broken') throw new Error('kitchen fire');
          return `recipe ${params.recipe}`;
        },
        Component: Recipe,
      },
      { path: 'old', loader: () => redirect('/pasta/new') },
      { path: 'away', loader: () => redirect('https://example.com/x') },
      {
        path: 'throws',
        Component: mount(() => () => {
          throw new Error('render');
        }),
      },
    ],
  },
];

it('runs on the core the env asks for', () => {
  expect('deferRender' in core).toBe(process.env.LITHENT_CORE === 'concurrent');
});

describe('createStaticHandler and StaticRouterProvider', () => {
  it('runs the loaders and draws the page; read functions are exact (RQ-17)', async () => {
    loaderCalls.length = 0;
    const context = await query(routes, '/pasta/carbonara');
    expect(context.statusCode).toBe(200);
    expect(loaderCalls.sort()).toEqual(['recipe carbonara', 'root']);
    const page = html(context);
    expect(page).toContain('<h1>recipe carbonara</h1>');
    expect(page).toContain('<i>carbonara /pasta/carbonara root-data</i>');
    // ":category/:recipe" is one route: ".." goes up one route, to "/" (React
    // Router's relative="route"), not one path segment.
    expect(page).toContain('<a href="/">back</a>');
  });

  it('a redirect is a response; a path in the app gets the basename', async () => {
    const handler = createStaticHandler(routes, { basename: '/app' });
    const result = await handler.query(request('/app/old'));
    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(302);
    expect((result as Response).headers.get('Location')).toBe('/app/pasta/new');
    const away = (await handler.query(request('/app/away'))) as Response;
    expect(away.headers.get('Location')).toBe('https://example.com/x');
  });

  it('statuses: 404 for no match and a thrown data(404), 500 for an error', async () => {
    const none = await query(routes, '/a/b/c');
    expect(none.statusCode).toBe(404);
    expect(html(none)).toBe('<em>404</em>');
    const missing = await query(routes, '/pasta/missing');
    expect(missing.statusCode).toBe(404);
    const broken = await query(routes, '/pasta/broken');
    expect(broken.statusCode).toBe(500);
    expect(html(broken)).toBe('<em>kitchen fire</em>');
  });

  it('a render error on the server draws the error view and makes the status 500', async () => {
    const context = await query(routes, '/throws');
    expect(context.statusCode).toBe(200);
    const page = html(context);
    expect(page).toBe('<em>render</em>');
    expect(context.statusCode).toBe(500);
  });

  it('two requests at once each draw their own data (DC-10)', async () => {
    let finish: Record<string, () => void> = {};
    const slow: RouteObject[] = [
      {
        path: '/:name',
        loader: ({ params }) =>
          new Promise<string>(
            resolve =>
              (finish[params.name!] = () => resolve(`data ${params.name}`))
          ),
        Component: mount<RouteProps>(() => props => (
          <p>{String(props.loaderData)}</p>
        )),
      },
    ];
    const handler = createStaticHandler(slow);
    const a = handler.query(request('/a'));
    const b = handler.query(request('/b'));
    await settle();
    finish.b();
    const contextB = (await b) as StaticHandlerContext;
    finish.a();
    const contextA = (await a) as StaticHandlerContext;
    expect(html(contextA)).toBe('<p>data a</p>');
    expect(html(contextB)).toBe('<p>data b</p>');
    finish = {};
  });
});

describe('serializeHydrationData', () => {
  it('is safe inside a script and keeps error kinds; production hides Error messages', async () => {
    const context = await query(routes, '/pasta/broken');
    (context.loaderData as Record<string, unknown>).root =
      '</script><script>alert(1)</script> ';
    const text = serializeHydrationData(context);
    expect(text).not.toContain('</script>');
    expect(text).not.toContain(' ');
    const parsed = JSON.parse(text);
    expect(parsed.loaderData.root).toBe('</script><script>alert(1)</script> ');
    expect(parsed.errors.root).toEqual({
      __type: 'Error',
      message: 'kitchen fire',
    });
    vi.stubEnv('NODE_ENV', 'production');
    expect(
      JSON.parse(serializeHydrationData(context)).errors.root.message
    ).toBe('Unexpected Server Error');
    vi.unstubAllEnvs();
    const missing = await query(routes, '/pasta/missing');
    expect(
      JSON.parse(serializeHydrationData(missing)).errors.root
    ).toMatchObject({
      __type: 'RouteErrorResponse',
      status: 404,
    });
  });
});

describe('hydration', () => {
  const serverPage = async (path: string) => {
    const context = await query(routes, path);
    const host = document.createElement('div');
    host.innerHTML = html(context);
    document.body.appendChild(host);
    return { host, data: JSON.parse(serializeHydrationData(context)) };
  };

  it('reuses the server nodes, runs no loader, and runs them on the first navigation', async () => {
    const { host, data: hydrationData } = await serverPage('/pasta/carbonara');
    const heading = host.querySelector('h1');
    loaderCalls.length = 0;
    const router = createMemoryRouter(routes, {
      initialEntries: ['/pasta/carbonara'],
      hydrationData,
    });
    await router.ready();
    const unmount = hydration(h(RouterProvider as never, { router }), host);
    cleanups.push(
      () => (
        unmount && (unmount as () => void)(), host.remove(), router.dispose()
      )
    );
    await settle();
    expect(loaderCalls).toEqual([]);
    expect(host.querySelector('h1')).toBe(heading);
    expect(host.querySelector('script')!.getAttribute('nonce')).toBe('n0nce');
    host
      .querySelector('a')!
      .dispatchEvent(
        new MouseEvent('click', { bubbles: true, cancelable: true })
      );
    await settle();
    await router.navigate('/soups/miso');
    await settle();
    expect(loaderCalls).toEqual(['recipe miso']);
    expect(host.querySelector('h1')!.textContent).toBe('recipe miso');
    expect(thrown).toEqual([]);
  });

  it('server errors come back as error responses and errors', async () => {
    const { data: hydrationData } = await serverPage('/pasta/missing');
    const router = createMemoryRouter(routes, {
      initialEntries: ['/pasta/missing'],
      hydrationData,
    });
    expect(isRouteErrorResponse(router.state.errors!.root)).toBe(true);
    router.dispose();
  });
});

describe('ScrollRestoration on the server (DC-18)', () => {
  it('a server page carries an inline script with the nonce that restores before hydration', async () => {
    const context = await query(routes, '/pasta/carbonara');
    const page = html(context);
    const script = /<script nonce="n0nce">(.*?)<\/script>/.exec(page);
    expect(script).not.toBe(null);
    sessionStorage.setItem(
      'lithent-router-scroll-positions',
      JSON.stringify({ k1: [0, 640] })
    );
    window.history.replaceState({ usr: null, key: 'k1' }, '');
    const calls: number[][] = [];
    const scrollTo = window.scrollTo;
    window.scrollTo = ((x: number, y: number) => {
      calls.push([x, y]);
    }) as typeof window.scrollTo;
    new Function(script![1])();
    window.scrollTo = scrollTo;
    expect(calls).toEqual([[0, 640]]);
    sessionStorage.clear();
  });

  it('without a nonce the script has no nonce attribute', async () => {
    const plain: RouteObject[] = [
      { path: '/', Component: mount(() => () => <ScrollRestoration />) },
    ];
    const page = html(await query(plain, '/'));
    expect(page).toMatch(/^<script>\(function/);
    expect(page).not.toContain('nonce');
  });

  it('a router without server data draws no script', async () => {
    const router = createMemoryRouter(routes, {
      initialEntries: ['/pasta/carbonara'],
    });
    await router.ready();
    const host = document.createElement('div');
    const unmount = core.render(h(RouterProvider as never, { router }), host);
    await settle();
    expect(host.querySelector('script')).toBe(null);
    unmount();
    router.dispose();
  });
});

it.each(['root', 'child'])(
  'hydrates only the skipped loader failure from %s',
  async source => {
    const fail = () => {
      throw Error('failed');
    };
    const routes: RouteObject[] = [
      {
        path: '/',
        id: 'root',
        Component: Outlet,
        loader: source === 'root' ? fail : () => 1,
        children: [
          {
            index: true,
            id: 'child',
            Component: Outlet,
            loader: source === 'child' ? fail : () => 2,
          },
        ],
      },
    ];
    const result = (await createStaticHandler(routes).query(
      new Request('https://example.test/')
    )) as StaticHandlerContext;
    const hydrationData = JSON.parse(serializeHydrationData(result));
    expect(hydrationData.errors.root).toBeTruthy();
    routes[0].clientLoader = Object.assign(() => 3, { hydrate: true });
    const router = createMemoryRouter(routes, { hydrationData });
    cleanups.push(() => router.dispose());
    await router.ready();
    expect(router.state.loaderData.root).toBe(3);
    if (source === 'child') expect(router.state.errors?.root).toBeTruthy();
    else expect(router.state.errors).toBeNull();
  }
);

it('clears a hydrated root error even when the child has no server data', async () => {
  const router = createMemoryRouter(
    [
      {
        path: '/',
        id: 'root',
        clientLoader: Object.assign(() => 1, { hydrate: true }),
        children: [{ index: true, id: 'child', hasServerLoader: true }],
      },
    ],
    { hydrationData: { loaderData: {}, errors: { root: 'failed' } } }
  );
  cleanups.push(() => router.dispose());
  await router.ready();
  expect(router.state.errors).toBeNull();
});
