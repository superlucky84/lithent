import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, mount, nextTick, render } from 'lithent';
import {
  Form,
  Outlet,
  RouterProvider,
  createMemoryRouter,
  data,
  redirect,
  submit,
  useBlocker,
  useFetcher,
  useParams,
} from '../index';
import type { Fetcher, MemoryRouterOptions, RouteObject } from '../index';
import { renderErrorHandlers } from '../context';

/** docs/ax-dx DC-3: what the browser console says in development. */

let errors: unknown[][];
let warnings: unknown[][];
const cleanups: (() => void)[] = [];
beforeEach(() => {
  errors = [];
  warnings = [];
  vi.stubEnv('NODE_ENV', 'development');
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    errors.push(args);
  });
  vi.spyOn(console, 'warn').mockImplementation((...args) => {
    warnings.push(args);
  });
});
afterEach(() => {
  close();
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const settle = async () => {
  for (let i = 0; i < 8; i++) {
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};
const fail = (message: string) => () => {
  throw new Error(message);
};
/** `text: message` of every report, without the prefix that all of them have. */
const said = () =>
  errors.map(([text, error]) => {
    expect(text).toMatch(/^\[lithent\/router\] /);
    const line = (text as string).replace('[lithent/router] ', '').trimEnd();
    return error instanceof Error ? `${line} ${error.message}` : line;
  });

const Page = mount(() => () => <p>page</p>);
const Layout = mount(() => () => <Outlet />);

const close = () => {
  while (cleanups.length) cleanups.pop()!();
};
const open = async (
  children: RouteObject[],
  path = '/ok',
  options: MemoryRouterOptions = {}
) => {
  close();
  const router = createMemoryRouter(
    [
      {
        id: 'root',
        path: '/',
        Component: Layout,
        children: [{ id: 'ok', path: 'ok', Component: Page }, ...children],
      },
    ],
    { initialEntries: [path], ...options }
  );
  const host = document.createElement('div');
  document.body.appendChild(host);
  const unmount = render(h(RouterProvider, { router }), host);
  cleanups.push(() => {
    unmount();
    router.dispose();
    host.remove();
  });
  await router.ready().catch(() => {});
  await settle();
  return { router, host };
};

/** The answer of a server that failed. */
const serverError = (id: string, message = 'server boom') =>
  (async () =>
    new Response(
      JSON.stringify({
        __lithentData: true,
        errors: { [id]: { __type: 'Error', message } },
      }),
      { status: 500 }
    )) as typeof fetch;

describe('a failed navigation', () => {
  it.each<[string, Partial<RouteObject>, string]>([
    ['loader', { loader: fail('boom') }, 'The loader of'],
    ['clientLoader', { clientLoader: fail('boom') }, 'The clientLoader of'],
    [
      'validateSearch',
      { validateSearch: fail('boom') as never },
      'The validateSearch of',
    ],
    [
      'clientMiddleware',
      { clientMiddleware: [fail('boom')] as never },
      'The clientMiddleware of',
    ],
    [
      'module',
      { lazy: () => Promise.reject(new Error('boom')) },
      'The module of',
    ],
  ])('names the %s, its route and the URL', async (_name, route, start) => {
    const bad = { id: 'bad', path: 'items/:id', Component: Page, ...route };
    const expected = `${start} route "bad" (/items/:id) failed on /items/1?a=1. boom`;
    // By a link, and as the first page.
    const { router } = await open([bad as RouteObject]);
    expect(errors).toEqual([]);
    await router.navigate('/items/1?a=1');
    expect(said()).toEqual([expected]);
    errors = [];
    await open([bad as RouteObject], '/items/1?a=1');
    expect(said()).toEqual([expected]);
  });

  it('names the file that the dev server gave', async () => {
    const { router } = await open([
      {
        id: 'bad',
        path: 'bad',
        file: 'src/routes/bad.tsx',
        loader: fail('boom'),
      } as RouteObject,
    ]);
    await router.navigate('/bad');
    expect(said()).toEqual([
      'The loader of src/routes/bad.tsx (/bad) failed on /bad. boom',
    ]);
  });

  it('reports every loader that failed, and an error once', async () => {
    const { router } = await open([
      {
        id: 'parent',
        path: 'parent',
        loader: fail('parent boom'),
        children: [{ id: 'one', path: 'one', loader: fail('one boom') }],
      },
    ]);
    await router.navigate('/parent/one');
    expect(said()).toEqual([
      'The loader of route "parent" (/parent) failed on /parent/one. parent boom',
      'The loader of route "one" (/parent/one) failed on /parent/one. one boom',
    ]);
    // One route is loaded again: the errors of the others stay on the screen.
    errors = [];
    await router.invalidate('root');
    expect(router.state.errors).not.toBeNull();
    expect(errors).toEqual([]);
  });

  it('names the URL of an absolute path, and none for a layout without a path', async () => {
    const { router } = await open([
      {
        id: 'shop',
        path: 'shop',
        children: [
          {
            id: 'shell',
            loader: fail('shell boom'),
            children: [
              { id: 'cart', path: '/shop/cart', loader: fail('cart boom') },
              { id: 'home', index: true, loader: fail('home boom') },
            ],
          },
        ],
      },
    ]);
    await router.navigate('/shop/cart');
    expect(said()).toEqual([
      'The loader of route "shell" failed on /shop/cart. shell boom',
      'The loader of route "cart" (/shop/cart) failed on /shop/cart. cart boom',
    ]);
    await router.navigate('/shop');
    expect(said().slice(3)).toEqual([
      'The loader of route "home" (/shop) failed on /shop. home boom',
    ]);
  });

  it('names a shouldRevalidate that threw', async () => {
    const { router } = await open([
      {
        id: 'list',
        path: 'list',
        loader: () => 1,
        shouldRevalidate: fail('boom') as never,
        Component: Page,
      },
    ]);
    await router.navigate('/list');
    expect(errors).toEqual([]);
    await router.navigate('/list?a=1');
    expect(said()).toEqual([
      'The shouldRevalidate of route "list" (/list) failed on /list?a=1. boom',
    ]);
  });

  it('says one line for an error of the server, whose console has the stack', async () => {
    const { router } = await open(
      [
        {
          id: 'parent',
          path: 'items',
          hasServerLoader: true,
          children: [{ id: 'bad', path: ':id', hasServerLoader: true }],
        } as RouteObject,
      ],
      '/ok',
      { fetch: serverError('root') }
    );
    await router.navigate('/items/1');
    expect(said()).toEqual(['GET /items/1 failed on the server: server boom']);
    expect(errors[0]).toHaveLength(1);
  });

  it('shows an answer that is not from the router, and keeps it out of data', async () => {
    const page = '<html><body>Bad Gateway</body></html>';
    const { router } = await open(
      [{ id: 'bad', path: 'bad', hasServerLoader: true } as RouteObject],
      '/ok',
      {
        fetch: (async () =>
          new Response(page, {
            status: 502,
            statusText: 'Bad Gateway',
          })) as typeof fetch,
      }
    );
    await router.navigate('/bad');
    const [text] = said();
    expect(errors).toHaveLength(1);
    expect(text).toContain('(502 Bad Gateway) is not from the router.');
    expect(text).toContain(page);
    const error = router.state.errors!.root;
    expect(error).toMatchObject({ status: 502, statusText: 'Bad Gateway' });
    expect((error as { data: unknown }).data).toBeInstanceOf(Error);
  });

  it('says it for a page that the server drew with an error', async () => {
    await open([{ id: 'bad', path: 'bad', Component: Page }], '/bad', {
      hydrationData: {
        loaderData: {},
        errors: { bad: { __type: 'Error', message: 'server boom' } },
      },
    });
    expect(said()).toEqual(['GET /bad failed on the server: server boom']);
  });

  it.each(['', ', in a module that comes later', ', also when that hydrates'])(
    'reports a validateSearch that fails on a page of the server, once%s',
    async when => {
      const validateSearch = (async () => fail('boom')()) as never;
      const clientLoader = when.includes('hydrates')
        ? Object.assign(() => 1, { hydrate: true as const })
        : undefined;
      await open(
        [
          {
            id: 'bad',
            path: 'bad',
            Component: Page,
            ...(when
              ? { lazy: async () => ({ validateSearch, clientLoader }) }
              : { validateSearch }),
          },
        ],
        '/bad',
        { hydrationData: { loaderData: {} } }
      );
      expect(said()).toEqual([
        'The validateSearch of route "bad" (/bad) failed on /bad. boom',
      ]);
    }
  );

  it('says that redirects go in a circle', async () => {
    const { router } = await open([
      { id: 'a', path: 'a', loader: () => redirect('/b') },
      { id: 'b', path: 'b', loader: () => redirect('/a') },
    ]);
    await router.navigate('/a');
    expect(said()).toEqual(['Too many redirects. The last was from /a to /b.']);
  });

  it('is quiet about answers, redirects and navigations that were left', async () => {
    let leave = () => {};
    const { router } = await open([
      {
        id: 'answer',
        path: 'answer',
        loader: () => {
          throw data('Ask the owner.', { status: 403 });
        },
      },
      {
        id: 'moved',
        path: 'moved',
        loader: fail('beside a redirect'),
        children: [{ id: 'to', index: true, loader: () => redirect('/ok') }],
      },
      {
        id: 'slow',
        path: 'slow',
        loader: () =>
          new Promise((_resolve, reject) => {
            leave = () => reject(new Error('left'));
          }),
      },
    ]);
    for (const path of ['/answer', '/nowhere', '/moved', '/ok']) {
      await router.navigate(path);
    }
    const slow = router.navigate('/slow');
    await router.navigate('/ok');
    leave();
    await slow;
    expect(errors).toEqual([]);
    expect(warnings).toEqual([]);
  });
});

describe('a failed submission', () => {
  const routes: RouteObject[] = [
    {
      id: 'task',
      path: 'tasks/:id',
      action: fail('boom'),
      Component: Page,
    },
    {
      id: 'answer',
      path: 'answer',
      action: () => {
        throw data('No.', { status: 409 });
      },
    },
    {
      id: 'board',
      path: 'board',
      Component: Layout,
      children: [{ id: 'list', index: true, Component: Page }],
    },
  ];
  const post = (action: string) => ({ method: 'post' as const, action });

  it('names the route of the action', async () => {
    const { router } = await open(routes);
    await submit(router, { a: '1' }, post('/tasks/2'));
    expect(said()).toEqual([
      'POST /tasks/2 failed in route "task" (/tasks/:id). boom',
    ]);
  });

  it('explains a 405, with and without ?index', async () => {
    const { router } = await open(routes);
    await submit(router, { a: '1' }, post('/board'));
    await submit(router, { a: '1' }, post('/board?index'));
    await submit(router, { a: '1' }, post('/ok?index'));
    const texts = said();
    expect(texts).toHaveLength(3);
    expect(texts[0]).toBe(
      '405 Method Not Allowed: no route action handles POST /board.\nIt matches route "root" (/), route "board" (/board), route "list" (/board), and none of them exports an action.\nExport `action` or `clientAction` from the route that should handle it, or give the form the `action` URL of a route that has one.'
    );
    expect(texts[1]).toContain(
      '"?index" asks for the index route, and route "list" (/board) exports no action.'
    );
    expect(texts[2]).toContain('and route "ok" (/ok) is not one.');
  });

  it('is quiet about an answer', async () => {
    const { router } = await open(routes);
    await submit(router, { a: '1' }, post('/answer'));
    expect(errors).toEqual([]);
  });
});

describe('a failed fetcher', () => {
  const openWithFetcher = async (
    children: RouteObject[],
    options?: MemoryRouterOptions
  ) => {
    let fetcher!: Fetcher;
    const { router } = await open(
      [
        {
          id: 'home',
          path: 'home',
          Component: mount(() => {
            fetcher = useFetcher();
            return () => <i>{fetcher.state}</i>;
          }),
        },
        ...children,
      ],
      '/home',
      options
    );
    return { fetcher, router };
  };

  it('names the request and the route', async () => {
    // An error takes the page away, and the fetcher with it.
    const bad = {
      id: 'bad',
      path: 'bad',
      loader: fail('load boom'),
      action: fail('submit boom'),
    };
    await (await openWithFetcher([bad])).fetcher.load('/bad?a=1');
    await (
      await openWithFetcher([bad])
    ).fetcher.submit({ a: '1' }, { method: 'delete', action: '/bad' });
    expect(said()).toEqual([
      `A fetcher's GET /bad?a=1 failed in route "bad" (/bad). load boom`,
      `A fetcher's DELETE /bad failed in route "bad" (/bad). submit boom`,
    ]);
  });

  it('explains a target without a loader or an action', async () => {
    await (await openWithFetcher([])).fetcher.load('/ok');
    await (
      await openWithFetcher([])
    ).fetcher.submit({ a: '1' }, { method: 'post', action: '/ok' });
    const texts = said();
    expect(texts).toHaveLength(2);
    expect(texts[0]).toBe(
      '400 Bad Request: no route loader handles GET /ok.\nIt matches route "root" (/), route "ok" (/ok), and none of them exports a loader.\nExport `loader` or `clientLoader` from the route that should handle it, or load the URL of a route that has one.'
    );
    expect(texts[1]).toContain('no route action handles POST /ok.');
  });

  it('says one line for an error of the server', async () => {
    const { fetcher } = await openWithFetcher(
      [{ id: 'bad', path: 'bad', hasServerLoader: true } as RouteObject],
      { fetch: serverError('bad') }
    );
    await fetcher.load('/bad');
    expect(said()).toEqual([
      `A fetcher's GET /bad failed on the server: server boom`,
    ]);
  });
});

describe('an error while the page is drawn', () => {
  it('is reported once, and a handler set later still gets it', async () => {
    const Bad = mount(() => fail('boom') as never);
    const { router } = await open([
      { id: 'bad', path: 'bad', Component: Bad },
      { id: 'worse', path: 'worse', Component: Bad },
    ]);
    await router.navigate('/bad');
    await settle();
    expect(said()).toEqual(['A component failed while /bad was drawn. boom']);
    errors = [];
    const recorder = vi.fn();
    renderErrorHandlers.set(router, recorder);
    await router.navigate('/ok');
    await router.navigate('/worse');
    await settle();
    expect(said()).toEqual(['A component failed while /worse was drawn. boom']);
    expect(recorder).toHaveBeenCalledTimes(1);
  });
});

describe('a mistake that the app survives', () => {
  const clickIn = async (host: HTMLElement) => {
    host.querySelector('button')!.click();
    await settle();
  };

  it('warns once about useFetcher() and useBlocker() in the function that draws', async () => {
    const Bad = mount(renew => () => {
      useFetcher();
      useBlocker(false);
      return <button onClick={renew}>again</button>;
    });
    const Two = mount(() => () => [<Bad />, <Bad />]);
    const { host } = await open(
      [{ id: 'bad', path: 'bad', Component: Two }],
      '/bad'
    );
    await clickIn(host);
    await clickIn(host);
    host.querySelectorAll('button')[1].click();
    await settle();
    expect(warnings.map(([text]) => (text as string).split(',')[0])).toEqual([
      '[lithent/router] useFetcher() was called after its component was drawn',
    ]);
    expect((warnings[0][1] as Error).stack).toContain('report.test.tsx');
    expect(errors).toEqual([]);
  });

  it('is quiet about setup, a key, and hooks that work anywhere', async () => {
    const Good = mount(renew => {
      const fetcher = useFetcher();
      const blocker = useBlocker(false);
      return () => {
        const shared = useFetcher({ key: 'shared' });
        const params = useParams();
        return (
          <button onClick={renew}>
            {fetcher.state} {blocker.state} {shared.state} {params.value.id}
          </button>
        );
      };
    });
    const { host, router } = await open(
      [{ id: 'good', path: 'good/:id', Component: Good }],
      '/good/1'
    );
    await clickIn(host);
    await router.navigate('/ok');
    await router.navigate('/good/2');
    await settle();
    await clickIn(host);
    expect(host.textContent).toBe('idle unblocked idle 2');
    expect(warnings).toEqual([]);
    expect(errors).toEqual([]);
  });

  it('is quiet about forms, fetcher forms and errors that the app shows', async () => {
    const View = mount(() => {
      const fetcher = useFetcher();
      return () => (
        <div>
          <Form method="post">
            <button>send</button>
          </Form>
          <fetcher.Form method="post" />
        </div>
      );
    });
    const { host } = await open(
      [{ id: 'form', path: 'form', action: () => 'ok', Component: View }],
      '/form'
    );
    await clickIn(host);
    expect(warnings).toEqual([]);
    expect(errors).toEqual([]);
  });

  it('tells how to have two routers', async () => {
    await open([]);
    const router = createMemoryRouter([{ path: '/', Component: Page }]);
    cleanups.push(() => router.dispose());
    expect(() =>
      render(h(RouterProvider, { router }), document.createElement('div'))
    ).toThrow(/createMemoryRouter\(\), pass `isolated`.*createRouterHooks/);
  });
});

it('says nothing outside development', async () => {
  for (const env of ['production', 'test']) {
    vi.stubEnv('NODE_ENV', env);
    const { router } = await open([
      {
        id: 'bad',
        path: 'bad',
        loader: fail('boom'),
        action: fail('boom'),
      },
      {
        id: 'draw',
        path: 'draw',
        Component: mount(() => fail('boom') as never),
      },
    ]);
    await router.navigate('/bad');
    await submit(router, { a: '1' }, { method: 'post', action: '/bad' });
    await submit(router, { a: '1' }, { method: 'post', action: '/ok' });
    await router.navigate('/draw');
    await settle();
    expect(errors).toEqual([]);
  }
});
