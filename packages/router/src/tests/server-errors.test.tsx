import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';
import { h, mount, render } from 'lithent';
import { renderToString } from 'lithent/ssr';
import {
  Meta,
  Outlet,
  RouterProvider,
  createMemoryRouter,
  data,
  isRouteErrorResponse,
  redirect,
  submit,
  useFetcher,
} from '../index';
import type {
  Fetcher,
  MiddlewareFunction,
  RouteErrorBoundaryProps,
  RouteObject,
} from '../index';
import {
  StaticRouterProvider,
  createStaticHandler,
  serializeHydrationData,
} from '../server';
import type {
  ServerErrorInfo,
  StaticHandlerContext,
  StaticHandlerOptions,
} from '../server';

/** docs/ax-dx DC-8: what the server writes down, and what it lets out. */

const fail = (message: string) => () => {
  throw new Error(message);
};
const Page = mount(() => () => <p>page</p>);
const Layout = mount(() => () => (
  <main>
    <Outlet />
  </main>
));
const ErrorView = mount<RouteErrorBoundaryProps>(() => ({ error }) => (
  <em>
    {isRouteErrorResponse(error)
      ? `${error.status} ${error.data}`
      : `${(error as Error).message}|${(error as Error).stack}`}
  </em>
));

const routes: RouteObject[] = [
  {
    id: 'root',
    path: '/',
    ErrorBoundary: ErrorView,
    Component: Layout,
    children: [
      { id: 'ok', path: 'ok', loader: () => 1, Component: Page },
      { path: 'home', children: [{ id: 'home', index: true }] },
      {
        id: 'item',
        path: 'items/:id',
        loader: fail('loader secret'),
        action: fail('action secret'),
        Component: Page,
      },
      {
        id: 'search',
        path: 'search',
        validateSearch: fail('search secret') as never,
        loader: () => 1,
        Component: Page,
      },
      {
        id: 'module',
        path: 'module',
        lazy: () => Promise.reject(new Error('module secret')),
      },
      {
        id: 'draw',
        path: 'draw',
        Component: mount(() => fail('draw secret') as never),
      },
      {
        id: 'answer',
        path: 'answer',
        loader: () => {
          throw data('Ask the owner.', { status: 403 });
        },
        action: () => {
          throw new Response('Locked by Kim.', { status: 409 });
        },
      },
      {
        id: 'guarded',
        path: 'guarded',
        middleware: [fail('middleware secret') as never],
        loader: () => 1,
        Component: Page,
      },
      {
        id: 'late',
        path: 'late',
        middleware: [
          async (_args, next) => {
            await next();
            throw redirect('/oops');
          },
        ],
        loader: fail('hidden by a redirect'),
        Component: Page,
      },
      {
        id: 'fence',
        path: 'fence',
        loader: () => redirect('/login'),
        Component: Layout,
        children: [
          {
            id: 'mid',
            path: 'mid',
            validateSearch: fail('beside a redirect') as never,
            Component: Layout,
            children: [
              {
                id: 'behind',
                path: 'behind',
                loader: fail('beside a redirect'),
                action: fail('before a redirect'),
                Component: Page,
                ErrorBoundary: ErrorView,
              },
            ],
          },
        ],
      },
    ],
  },
];

type Call = [unknown, ServerErrorInfo];
let calls: Call[];
let logged: unknown[][];
const onError = (error: unknown, info: ServerErrorInfo) =>
  void calls.push([error, info]);

beforeEach(() => {
  calls = [];
  logged = [];
  vi.spyOn(console, 'error').mockImplementation((...args) => {
    logged.push(args);
  });
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
  delete (globalThis as Record<string, unknown>).__lithentRouterFixStack;
});

const run = (
  path: string,
  init?: RequestInit,
  options: StaticHandlerOptions = { onError }
) =>
  createStaticHandler(routes, options).query(
    new Request(`http://localhost${path}`, init)
  );
const draw = (context: StaticHandlerContext | Response) =>
  renderToString(
    h(StaticRouterProvider, { context: context as StaticHandlerContext })
  );
const post = { method: 'POST', body: new URLSearchParams({ a: '1' }) };
const seen = () =>
  calls.map(
    ([error, { source, routeId }]) =>
      `${source} ${routeId}: ${(error as Error).message}`
  );

describe('onError', () => {
  it.each([
    ['loader', '/items/1', undefined, 'loader item: loader secret'],
    ['action', '/items/1', post, 'action item: action secret'],
    [
      'validateSearch',
      '/search',
      undefined,
      'validateSearch search: search secret',
    ],
    ['module', '/module', undefined, 'module module: module secret'],
    [
      'middleware',
      '/guarded',
      undefined,
      'middleware guarded: middleware secret',
    ],
  ])(
    'gets a failed %s once, for a page and for its data',
    async (_name, path, init, expected) => {
      draw(await run(path, init));
      expect(seen()).toEqual([expected]);
      calls = [];
      const id = path.split('/')[1].replace('items', 'item');
      const result = await run(`${path}?_data=${id}`, init);
      expect((result as Response).status).toBe(500);
      expect(seen()).toEqual([expected]);
      expect(logged).toEqual([]);
    }
  );

  it('gets a root module that fails for an address without a route', async () => {
    const handler = createStaticHandler(
      [{ id: 'root', path: '/', lazy: () => Promise.reject(new Error('no')) }],
      { onError }
    );
    const context = await handler.query(new Request('http://localhost/x/y'));
    expect((context as StaticHandlerContext).statusCode).toBe(500);
    expect(seen()).toEqual(['module root: no']);
  });

  it('gets an error while the page is drawn, also from a copy of the context', async () => {
    const context = (await run('/draw')) as StaticHandlerContext;
    expect(seen()).toEqual([]);
    const copy = { ...context };
    expect(draw(copy)).toContain('draw secret');
    expect(copy.statusCode).toBe(500);
    expect(seen()).toEqual(['render undefined: draw secret']);
    expect(calls[0][1].request.url).toBe('http://localhost/draw');
  });

  it('gets the request, the params and the context of the request', async () => {
    const request = new Request('http://localhost/items/7');
    await createStaticHandler(routes, { onError }).query(request);
    const [, info] = calls[0];
    expect(info.request).toBe(request);
    expect(info.params).toEqual({ id: '7' });
    expect(info.context.get).toBeTypeOf('function');
  });

  it('is not called for what the app threw on purpose, a 404 or a 405', async () => {
    for (const [path, init, status] of [
      ['/answer', undefined, 403],
      ['/answer', post, 409],
      ['/nowhere', undefined, 404],
      ['/ok', post, 405],
      ['/ok', undefined, 200],
    ] as const) {
      const context = (await run(path, init)) as StaticHandlerContext;
      expect(context.statusCode).toBe(status);
      draw(context);
    }
    expect(calls).toEqual([]);
    expect(logged).toEqual([]);
  });

  it('is not called for a request that was given up', async () => {
    const gone = new AbortController();
    gone.abort();
    await run('/items/1', { signal: gone.signal });
    expect(calls).toEqual([]);
  });

  it('leaves out a loader beside one that redirects, and nothing else', async () => {
    expect(((await run('/fence/mid/behind')) as Response).status).toBe(302);
    expect(seen()).toEqual([]);
    const sent = (await run('/fence/mid/behind', post)) as Response;
    expect(sent.status).toBe(302);
    expect(seen()).toEqual(['action behind: before a redirect']);
    calls = [];
    // The middleware redirects because of the failure: the failure is news.
    expect(((await run('/late')) as Response).status).toBe(302);
    expect(seen()).toEqual(['loader late: hidden by a redirect']);
  });

  it('may fail itself: the page still goes out', async () => {
    const broken = [
      () => {
        throw new Error('reporter');
      },
      () => Promise.reject(new Error('reporter')),
    ];
    for (const onError of broken) {
      logged = [];
      const context = (await run('/items/1', undefined, {
        onError,
      })) as StaticHandlerContext;
      expect(context.statusCode).toBe(500);
      await new Promise(resolve => setTimeout(resolve));
      expect(logged).toHaveLength(1);
      expect(logged[0][0]).toBe('[lithent/router] onError failed.\n');
    }
  });
});

describe('without onError', () => {
  it('writes the error to the console, in development and in production', async () => {
    for (const env of ['development', 'production']) {
      vi.stubEnv('NODE_ENV', env);
      logged = [];
      draw(await run('/items/1?token=t', undefined, {}));
      draw(await run('/draw', undefined, {}));
      draw(await run('/module', undefined, {}));
      expect(logged.map(([text]) => text)).toEqual([
        '[lithent/router] The loader of route "item" (/items/:id) failed on GET /items/1.\n',
        '[lithent/router] A component failed while GET /draw was drawn.\n',
        '[lithent/router] route "module" (/module) could not be loaded on GET /module.\n',
      ]);
      expect((logged[0][1] as Error).message).toBe('loader secret');
    }
  });

  it('writes an error of a page whose context no query() made', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    const context = await run('/draw');
    // Entries have no symbols.
    draw(Object.fromEntries(Object.entries(context)) as never);
    expect(calls).toEqual([]);
    expect(logged).toEqual([
      [
        '[lithent/router] A component failed while a page was drawn.\n',
        expect.objectContaining({ message: 'draw secret' }),
      ],
    ]);
  });

  it('is quiet in tests', async () => {
    draw(await run('/items/1', undefined, {}));
    expect(logged).toEqual([]);
  });

  it('gives the error to the dev server first, for the lines of the files', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    (globalThis as Record<string, unknown>).__lithentRouterFixStack = (
      error: Error
    ) => {
      error.stack = 'fixed';
    };
    await run('/items/1', undefined, {});
    expect((logged[0][1] as Error).stack).toBe('fixed');
  });

  it('tells why a submission got a 405, in development only', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    await run('/ok?a=1', post, {});
    await run('/home?index', post, {});
    await run('/ok?index', post, {});
    const texts = logged.map(([text]) => text as string);
    expect(texts[0]).toContain(
      '405 Method Not Allowed: no route action handles POST /ok?a=1.\nIt matches route "root" (/), route "ok" (/ok), and none of them exports an action.\nExport `action`'
    );
    expect(texts[1]).toContain('route "home" (/home) exports no action.');
    expect(texts[2]).toContain('route "ok" (/ok) is not one.');
    vi.stubEnv('NODE_ENV', 'production');
    logged = [];
    await run('/ok', post, {});
    expect(logged).toEqual([]);
  });
});

describe('what the page shows in production', () => {
  beforeEach(() => vi.stubEnv('NODE_ENV', 'production'));

  it.each(['/items/1', '/draw'])(
    'hides the message and the stack of an error: %s',
    async path => {
      const context = (await run(path)) as StaticHandlerContext;
      const page = draw(context);
      expect(page).toContain('<em>Unexpected Server Error|undefined</em>');
      expect(page + serializeHydrationData(context)).not.toContain('secret');
      // The app's own server code still has the error.
      if (context.errors) {
        expect((context.errors.root as Error).message).toBe('loader secret');
      }
      expect(seen()).toHaveLength(1);
    }
  );

  it('hides it in the view of an app without an ErrorBoundary', async () => {
    const plain: RouteObject[] = [
      { id: 'root', path: '/', loader: fail('loader secret'), Component: Page },
      {
        id: 'draw',
        path: '/draw',
        Component: mount(() => fail('draw secret') as never),
      },
    ];
    const handler = createStaticHandler(plain, { onError });
    for (const path of ['/', '/draw']) {
      const page = draw(
        await handler.query(new Request(`http://localhost${path}`))
      );
      expect(page).toContain('<p>Unexpected Server Error</p>');
      expect(page).not.toContain('secret');
    }
  });

  it('hides it from meta', async () => {
    const handler = createStaticHandler(
      [
        {
          id: 'root',
          path: '/',
          loader: fail('loader secret'),
          meta: ({ error }) => [{ title: `Failed: ${error}` }],
          Layout: mount((_renew, _props, children) => () => (
            <div>
              <Meta />
              {children}
            </div>
          )),
          ErrorBoundary: ErrorView,
        } as RouteObject,
      ],
      { onError }
    );
    const page = draw(await handler.query(new Request('http://localhost/')));
    expect(page).toContain(
      '<title>Failed: Error: Unexpected Server Error</title>'
    );
    expect(page).not.toContain('secret');
  });

  it('shows what the app threw on purpose', async () => {
    expect(draw(await run('/answer'))).toContain('<em>403 Ask the owner.</em>');
    expect(draw(await run('/answer', post))).toContain(
      '<em>409 Locked by Kim.</em>'
    );
  });
});

describe('on a host without NODE_ENV', () => {
  it.each([
    ['is not set', () => vi.stubEnv('NODE_ENV', undefined)],
    ['has no process to be in', () => vi.stubGlobal('process', undefined)],
  ])('hides the message when it %s', async (_name, prepare) => {
    prepare();
    let out = '';
    try {
      for (const path of ['/items/1', '/draw']) {
        const context = (await run(path)) as StaticHandlerContext;
        out += draw(context) + serializeHydrationData(context);
      }
    } finally {
      vi.unstubAllGlobals();
    }
    expect(out).toContain('<em>Unexpected Server Error|undefined</em>');
    expect(out).not.toContain('secret');
    expect(seen()).toHaveLength(2);
  });
});

describe('error.data in the browser', () => {
  const DATA_HEADER = 'X-Lithent-Router-Data';
  let fetcher: Fetcher;
  const Start = mount(() => {
    fetcher = useFetcher();
    return () => <p>{fetcher.state}</p>;
  });
  /** The server, and a browser whose router asks it. */
  const site = (middleware: MiddlewareFunction) => {
    const route = { id: 'members', path: 'members', Component: Page };
    const tree = (members: object) =>
      [
        {
          id: 'root',
          path: '/',
          Component: Layout,
          children: [{ id: 'ok', path: 'ok', Component: Start }, members],
        },
      ] as RouteObject[];
    const handler = createStaticHandler(
      tree({
        ...route,
        middleware: [middleware],
        loader: () => 'loaded',
        action: () => 'done',
      })
    );
    const ask = async (path: string, init?: RequestInit) =>
      (await handler.query(
        new Request(new URL(path, 'http://localhost'), init)
      )) as Response;
    const browser = async (options: object = {}) => {
      const router = createMemoryRouter(
        tree({ ...route, hasServerLoader: true, hasServerAction: true }),
        {
          initialEntries: ['/ok'],
          fetch: ((url: string, init?: RequestInit) =>
            ask(url, init)) as typeof fetch,
          ...options,
        }
      );
      await router.ready();
      return router;
    };
    return { handler, ask, browser };
  };
  const members = () =>
    new Response('Members only.', { status: 403, statusText: 'Forbidden' });

  it.each<[string, MiddlewareFunction]>([
    ['returned', async () => members()],
    [
      'returned with the headers of the page',
      async (_args, next) => {
        const { headers } = await next();
        return new Response('Members only.', { status: 403, headers });
      },
    ],
    [
      'thrown',
      async () => {
        throw members();
      },
    ],
  ])(
    'is the text of a Response that a middleware has %s',
    async (_name, middleware) => {
      vi.stubEnv('NODE_ENV', 'development');
      const { browser } = site(middleware);
      const router = await browser();
      onTestFinished(
        render(h(RouterProvider, { router }), document.createElement('div'))
      );
      const to = { method: 'post', action: '/members' } as const;
      for (const ask of [
        () => router.navigate('/members'),
        () => submit(router, { a: '1' }, to),
        () => fetcher.load('/members'),
        () => fetcher.submit({ a: '1' }, to),
      ]) {
        await ask();
        expect(Object.values(router.state.errors ?? {})).toEqual([
          expect.objectContaining({ status: 403, data: 'Members only.' }),
        ]);
        await router.navigate('/ok');
        expect(router.state.errors).toBeNull();
        // The concurrent core draws the fetcher's component a task later.
        await new Promise(resolve => setTimeout(resolve));
      }
      // It is the app's answer: nothing went wrong.
      expect(logged).toEqual([]);
    }
  );

  it('marks the answer for the browser only', async () => {
    const { ask } = site(async () => members());
    const page = await ask('/members');
    expect(await page.text()).toBe('Members only.');
    expect(page.headers.has(DATA_HEADER)).toBe(false);
    const answer = await ask('/members?_data=members');
    expect(await answer.text()).toBe('Members only.');
    expect(answer.headers.has(DATA_HEADER)).toBe(true);
  });

  it('leaves what a middleware makes of the data as it is', async () => {
    const { browser } = site(async (_args, next) => {
      const { body, status } = await next();
      return new Response(body, { status });
    });
    const router = await browser();
    await router.navigate('/members');
    expect(router.state.errors).toBeNull();
    expect(router.state.loaderData.members).toBe('loaded');
    const same = await site(
      async () => new Response(null, { status: 304 })
    ).ask('/members?_data=members');
    expect(same.status).toBe(304);
  });

  it.each([[null], ['text'], [{ code: 7 }]])(
    'comes back as it was thrown when it is no error: %j',
    async thrown => {
      const context = (await createStaticHandler([
        {
          id: 'root',
          path: '/',
          loader: () => {
            throw thrown;
          },
        },
      ]).query(new Request('http://localhost/'))) as StaticHandlerContext;
      const { browser } = site((_args, next) => next());
      const router = await browser({
        hydrationData: JSON.parse(serializeHydrationData(context)),
      });
      expect(router.state.errors).toEqual({ root: thrown });
    }
  );

  it('is an Error for a 405, on the page of the server and after it', async () => {
    const { handler, browser } = site((_args, next) => next());
    const context = (await handler.query(
      new Request('http://localhost/ok', post)
    )) as StaticHandlerContext;
    const router = await browser({
      hydrationData: JSON.parse(serializeHydrationData(context)),
    });
    for (const { errors } of [context, router.state]) {
      expect(Object.values(errors!)).toEqual([
        expect.objectContaining({
          status: 405,
          data: new Error('No route action handles POST "/ok"'),
        }),
      ]);
    }
  });
});

it('shows the message in development', async () => {
  vi.stubEnv('NODE_ENV', 'development');
  expect(draw(await run('/items/1'))).toContain('loader secret');
  expect(draw(await run('/draw'))).toContain('draw secret');
});
