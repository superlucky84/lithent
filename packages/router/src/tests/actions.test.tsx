// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { h, mount } from 'lithent';
import { renderToString, hydration } from 'lithent/ssr';
import { act, cleanup, render } from 'lithent/test';
import {
  Form,
  Outlet,
  RouterProvider,
  createMemoryRouter,
  createRouterHooks,
  data,
  isRouteErrorResponse,
  redirect,
  submit,
  useActionData,
  useLocation,
  useNavigation,
  useSubmit,
} from '../index';
import type { Navigation, RouteErrorBoundaryProps, RouteProps } from '../index';
import {
  StaticRouterProvider,
  createStaticHandler,
  serializeHydrationData,
} from '../server';
import type { StaticHandlerContext } from '../server';
import lithentRouter, { MANIFEST_FILE, ROUTES_MODULE } from '../vite';
import type { RouteManifest } from '../vite';
import type { RouteObject } from '../router';

afterEach(() => cleanup());

const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('route action, <Form>, useSubmit, useActionData, and SSR POST (#149)', () => {
  it('submits GET <Form> as query params and respects onSubmit preventDefault', async () => {
    const Search = mount<RouteProps>(() => ({ loaderData }) => (
      <div>
        <Form method="get" action="/search">
          <input name="q" value="pasta" />
          <button type="submit">Go</button>
        </Form>
        <Form method="get" action="/blocked" onSubmit={e => e.preventDefault()}>
          <button type="submit">Blocked</button>
        </Form>
        <p data-testid="result">{String(loaderData || '')}</p>
      </div>
    ));
    const router = createMemoryRouter(
      [
        {
          id: 'search',
          path: '/search',
          loader: ({ request }) =>
            `query:${new URL(request.url).searchParams.get('q') || ''}`,
          Component: Search,
        },
        {
          id: 'blocked',
          path: '/blocked',
          Component: mount(() => () => <p>blocked</p>),
        },
      ],
      { initialEntries: ['/search'] }
    );
    await router.ready();
    const { container } = render(<RouterProvider router={router} />);

    const forms = container.querySelectorAll('form');
    expect(forms[0].getAttribute('method')).toBe('get');
    expect(forms[0].getAttribute('action')).toBe('/search');

    await act(async () => {
      forms[1].dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true })
      );
    });
    expect(router.state.location.pathname).toBe('/search');

    await act(async () => {
      forms[0].dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true })
      );
      await new Promise(r => setTimeout(r, 0));
    });
    expect(router.state.location.search).toBe('?q=pasta');
    expect(container.querySelector('[data-testid="result"]')?.textContent).toBe(
      'query:pasta'
    );
    router.dispose();
  });

  it('tracks submitting → loading → idle navigation states, revalidates cached loaders, and delivers actionData via prop and useActionData', async () => {
    let items = ['a'];
    let loaderRuns = 0;
    const actionGate = deferred<{ added: string }>();
    const loaderGate = deferred<string[]>();
    const navTrace: Array<{
      state: Navigation['state'];
      formMethod?: string;
      formAction?: string;
      title?: FormDataEntryValue | null;
    }> = [];

    const Status = mount(() => {
      const nav = useNavigation();
      const ad = useActionData<{ added: string }>();
      const scoped = useActionData<{ added: string }>('items');
      const other = useActionData<{ added: string }>('other');
      return () => (
        <div data-testid="status">
          {nav.value.state}|
          {nav.value.state !== 'idle' ? nav.value.formMethod || '' : ''}|
          {ad.value?.added || ''}|{scoped.value?.added || ''}|
          {other.value ? 'wrong' : 'none'}
        </div>
      );
    });

    const Items = mount<RouteProps>(() => ({ loaderData, actionData }) => (
      <div>
        <Status />
        <ul data-testid="list">{(loaderData as string[]).join(',')}</ul>
        <p data-testid="prop-ad">
          {(actionData as { added?: string } | undefined)?.added || ''}
        </p>
        <Form method="post">
          <input name="title" value="b" />
          <button type="submit" name="intent" value="create">
            Add
          </button>
        </Form>
      </div>
    ));

    const router = createMemoryRouter(
      [
        {
          id: 'items',
          path: '/items',
          staleTime: 60_000,
          loader: async () => {
            loaderRuns += 1;
            if (loaderRuns === 2) return loaderGate.promise;
            return [...items];
          },
          action: async ({ request }) => {
            const fd = await request.formData();
            const title = String(fd.get('title'));
            const intent = String(fd.get('intent'));
            items = [...items, `${title}:${intent}`];
            return actionGate.promise;
          },
          Component: Items,
        },
        {
          id: 'other',
          path: '/other',
          Component: mount(() => () => <p>other</p>),
        },
      ],
      { initialEntries: ['/items'] }
    );
    await router.ready();
    expect(loaderRuns).toBe(1);

    const unsub = router.subscribe(s => {
      const n = s.navigation;
      navTrace.push({
        state: n.state,
        formMethod: n.state !== 'idle' ? n.formMethod : undefined,
        formAction: n.state !== 'idle' ? n.formAction : undefined,
        title: n.state !== 'idle' ? n.formData?.get('title') : undefined,
      });
    });

    const { container } = render(<RouterProvider router={router} />);
    const form = container.querySelector('form')!;
    const button = container.querySelector('button')!;

    // Dispatch submit with submitter
    const submitEvent = new Event('submit', {
      bubbles: true,
      cancelable: true,
    });
    Object.defineProperty(submitEvent, 'submitter', { value: button });

    await act(() => {
      form.dispatchEvent(submitEvent);
    });

    expect(router.state.navigation.state).toBe('submitting');
    expect(container.querySelector('[data-testid="status"]')?.textContent).toBe(
      'submitting|POST|||none'
    );

    await act(async () => {
      actionGate.resolve({ added: 'b:create' });
      await new Promise(r => setTimeout(r, 0));
    });

    // Now revalidating loaders (staleTime cache was cleared!)
    expect(router.state.navigation.state).toBe('loading');
    expect(loaderRuns).toBe(2);
    expect(container.querySelector('[data-testid="status"]')?.textContent).toBe(
      'loading|POST|||none'
    );

    await act(async () => {
      loaderGate.resolve([...items]);
      await new Promise(r => setTimeout(r, 0));
    });

    expect(router.state.navigation.state).toBe('idle');
    expect(container.querySelector('[data-testid="list"]')?.textContent).toBe(
      'a,b:create'
    );
    expect(
      container.querySelector('[data-testid="prop-ad"]')?.textContent
    ).toBe('b:create');
    expect(container.querySelector('[data-testid="status"]')?.textContent).toBe(
      'idle||b:create|b:create|none'
    );
    expect(navTrace[0]).toMatchObject({
      state: 'submitting',
      formMethod: 'POST',
      formAction: '/items',
      title: 'b',
    });
    expect(
      navTrace.some(n => n.state === 'loading' && n.formMethod === 'POST')
    ).toBe(true);

    // Hash-only navigation preserves actionData
    await act(async () => {
      await router.navigate('/items#section');
    });
    expect(router.state.actionData).toEqual({ items: { added: 'b:create' } });

    // Normal navigation clears actionData
    await act(async () => {
      await router.navigate('/other');
    });
    expect(router.state.actionData).toBeNull();

    unsub();
    router.dispose();
  });

  it('handles PUT/PATCH/DELETE, redirects with cache invalidation, errors, and 405 missing actions', async () => {
    let count = 0;
    const methods: string[] = [];

    const ErrorView = mount<RouteErrorBoundaryProps>(() => ({ error }) => (
      <p data-testid="err">
        {isRouteErrorResponse(error)
          ? `${error.status}:${JSON.stringify(error.data)}`
          : String((error as Error).message)}
      </p>
    ));

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          ErrorBoundary: ErrorView,
          Component: mount(() => () => <Outlet />),
          children: [
            {
              id: 'edit',
              path: 'edit',
              action: async ({ request }) => {
                methods.push(request.method);
                const fd = await request.formData();
                if (fd.get('mode') === 'throw-data') {
                  throw data({ reason: 'bad-input' }, { status: 422 });
                }
                count += 1;
                return redirect('/done');
              },
              Component: mount(() => () => <p>edit</p>),
            },
            {
              id: 'done',
              path: 'done',
              staleTime: 60_000,
              loader: () => `count:${count}`,
              Component: mount<RouteProps>(() => ({ loaderData }) => (
                <p data-testid="done">{String(loaderData)}</p>
              )),
            },
            {
              id: 'readonly',
              path: 'readonly',
              staleTime: 60_000,
              loader: () => `readonly:${count}`,
              Component: mount<RouteProps>(() => ({ loaderData }) => (
                <p data-testid="readonly">{String(loaderData)}</p>
              )),
            },
          ],
        },
      ],
      { initialEntries: ['/readonly'] }
    );
    await router.ready();
    const { container } = render(<RouterProvider router={router} />);
    expect(
      container.querySelector('[data-testid="readonly"]')?.textContent
    ).toBe('readonly:0');
    await act(async () => {
      await router.navigate('/done');
    });
    expect(container.querySelector('[data-testid="done"]')?.textContent).toBe(
      'count:0'
    );

    // PATCH redirecting back to /done must bypass /done's staleTime cache and clear off-screen /readonly cache
    await act(async () => {
      await submit(
        router,
        { mode: 'ok' },
        { method: 'patch', action: '/edit' }
      );
    });
    expect(methods).toEqual(['PATCH']);
    expect(router.state.location.pathname).toBe('/done');
    expect(router.state.actionData).toBeNull();
    expect(container.querySelector('[data-testid="done"]')?.textContent).toBe(
      'count:1'
    );

    // DELETE throwing data(422) routes to ErrorBoundary
    await act(async () => {
      await submit(
        router,
        { mode: 'throw-data' },
        { method: 'delete', action: '/edit' }
      );
    });
    expect(methods).toEqual(['PATCH', 'DELETE']);
    expect(container.querySelector('[data-testid="err"]')?.textContent).toBe(
      '422:{"reason":"bad-input"}'
    );

    // Navigating clears error and off-screen /readonly cache was cleared by the earlier PATCH mutation;
    // POST to route without action yields 405
    await act(async () => {
      await router.navigate('/readonly');
    });
    expect(
      container.querySelector('[data-testid="readonly"]')?.textContent
    ).toBe('readonly:1');
    await act(async () => {
      await submit(router, { x: '1' }, { method: 'post', action: '/readonly' });
    });
    expect(container.querySelector('[data-testid="err"]')?.textContent).toMatch(
      /^405:/
    );

    router.dispose();
  });

  it('disambiguates index vs layout actions via ?index and supports isolated createRouterHooks', async () => {
    const calls: string[] = [];

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          action: async () => {
            calls.push('root');
            return 'from-root';
          },
          Component: mount(() => () => (
            <div>
              <Form method="post" data-testid="root-form">
                <button type="submit">Root</button>
              </Form>
              <Outlet />
            </div>
          )),
          children: [
            {
              id: 'home',
              index: true,
              action: async () => {
                calls.push('home');
                return 'from-home';
              },
              Component: mount(() => () => (
                <Form method="post" data-testid="home-form">
                  <button type="submit">Home</button>
                </Form>
              )),
            },
          ],
        },
      ],
      { initialEntries: ['/'] }
    );
    await router.ready();

    const hooks = createRouterHooks(router);
    let submitFn!: ReturnType<typeof useSubmit>;
    const Panel = mount(() => {
      const ad = hooks.useActionData<string>();
      submitFn = hooks.useSubmit();
      return () => <span data-testid="panel">{ad.value || 'empty'}</span>;
    });

    const { container } = render(
      <div>
        <RouterProvider router={router} isolated />
        <Panel />
      </div>
    );

    const rootForm = container.querySelector('[data-testid="root-form"]')!;
    const homeForm = container.querySelector('[data-testid="home-form"]')!;
    expect(rootForm.getAttribute('action')).toBe('/');
    expect(homeForm.getAttribute('action')).toBe('/?index');

    await act(async () => {
      homeForm.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true })
      );
      await new Promise(r => setTimeout(r, 0));
    });
    expect(calls).toEqual(['home']);
    expect(container.querySelector('[data-testid="panel"]')?.textContent).toBe(
      'from-home'
    );

    await act(async () => {
      rootForm.dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true })
      );
      await new Promise(r => setTimeout(r, 0));
    });
    expect(calls).toEqual(['home', 'root']);
    expect(container.querySelector('[data-testid="panel"]')?.textContent).toBe(
      'from-root'
    );

    // Programmatic bound useSubmit with URLSearchParams
    await act(async () => {
      await submitFn(new URLSearchParams({ k: 'v' }), {
        method: 'post',
        action: '/?index',
      });
    });
    expect(calls).toEqual(['home', 'root', 'home']);
    expect(container.querySelector('[data-testid="panel"]')?.textContent).toBe(
      'from-home'
    );

    router.dispose();
  });

  it('supports clientAction + serverAction() without body-consumed errors, ?_data= POST, Set-Cookie redirect, and aborts superseded submissions', async () => {
    const serverHandler = createStaticHandler([
      {
        id: 'items',
        path: '/items',
        loader: () => 'loaded',
        action: async ({ request }) => {
          const fd = await request.formData();
          const mode = fd.get('mode');
          if (mode === 'redirect') {
            return redirect('/after', {
              headers: { 'Set-Cookie': 'flash=saved; Path=/' },
            });
          }
          if (mode === 'fail') {
            throw data('nope', { status: 400 });
          }
          return { serverSaw: fd.get('name') };
        },
      },
      { id: 'after', path: '/after', loader: () => 'after-page' },
    ]);

    const seenHeaders: string[] = [];
    const customFetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit
    ) => {
      const req =
        input instanceof Request ? input : new Request(String(input), init);
      const res = await serverHandler.query(req);
      if (!(res instanceof Response)) {
        throw new Error('Expected Response from ?_data= POST');
      }
      const cookie = res.headers.get('Set-Cookie');
      if (cookie) seenHeaders.push(cookie);
      return res;
    }) as typeof globalThis.fetch;

    const router = createMemoryRouter(
      [
        {
          id: 'items',
          path: '/items',
          hasServerAction: true,
          loader: () => 'loaded',
          clientAction: async ({ request, serverAction }) => {
            // Reading formData in clientAction MUST NOT prevent serverAction() from sending the body!
            const fd = await request.formData();
            const clientSaw = fd.get('name');
            const serverRes = (await serverAction()) as { serverSaw: string };
            return { clientSaw, serverSaw: serverRes.serverSaw };
          },
        },
        { id: 'after', path: '/after', loader: () => 'after-page' },
      ],
      { initialEntries: ['/items'], fetch: customFetch }
    );
    await router.ready();

    await submit(
      router,
      { name: 'alice' },
      { method: 'post', action: '/items' }
    );
    expect(router.state.actionData).toEqual({
      items: { clientSaw: 'alice', serverSaw: 'alice' },
    });

    // Redirect through ?_data= preserves Set-Cookie header
    await submit(
      router,
      { mode: 'redirect', name: 'bob' },
      { method: 'post', action: '/items' }
    );
    expect(router.state.location.pathname).toBe('/after');
    expect(seenHeaders).toEqual(['flash=saved; Path=/']);

    // Error through ?_data= revives RouteErrorResponse
    await submit(
      router,
      { mode: 'fail', name: 'bad' },
      { method: 'post', action: '/items' }
    );
    expect(isRouteErrorResponse(router.state.errors?.after)).toBe(true);
    expect((router.state.errors?.after as { status: number }).status).toBe(400);

    router.dispose();

    // Abort superseded submission
    const slow = deferred<string>();
    let firstAborted = false;
    let callNum = 0;
    const abortRouter = createMemoryRouter(
      [
        {
          id: 'a',
          path: '/a',
          action: async ({ request }) => {
            callNum += 1;
            if (callNum === 1) {
              request.signal.addEventListener('abort', () => {
                firstAborted = true;
              });
              return slow.promise;
            }
            return 'second';
          },
        },
      ],
      { initialEntries: ['/a'] }
    );
    await abortRouter.ready();
    const p1 = submit(abortRouter, { n: '1' }, { method: 'post' });
    const p2 = submit(abortRouter, { n: '2' }, { method: 'post' });
    await p2;
    slow.resolve('first');
    await p1;
    expect(firstAborted).toBe(true);
    expect(abortRouter.state.actionData).toEqual({ a: 'second' });
    abortRouter.dispose();
  });

  it('handles full-document SSR POST (action → GET loaders, status 400, redirect, error boundary, and hydration)', async () => {
    const loaderMethods: string[] = [];
    const loaderCookies: Array<string | null> = [];
    const routes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        loader: ({ request }) => {
          loaderMethods.push(request.method);
          loaderCookies.push(request.headers.get('cookie'));
          return 'root-data';
        },
        ErrorBoundary: mount<RouteErrorBoundaryProps>(() => ({ error }) => (
          <div data-testid="root-err">
            err:{isRouteErrorResponse(error) ? error.status : '500'}
          </div>
        )),
        Component: mount<RouteProps>(() => ({ loaderData }) => (
          <main data-root={String(loaderData)}>
            <Outlet />
          </main>
        )),
        children: [
          {
            id: 'signup',
            path: 'signup',
            loader: ({ request }) => {
              loaderMethods.push(request.method);
              return 'signup-loader';
            },
            action: async ({ request }) => {
              const fd = await request.formData();
              const email = String(fd.get('email') || '');
              if (email === 'ok@example.com') {
                return redirect('/welcome', {
                  headers: { 'Set-Cookie': 'auth=1' },
                });
              }
              if (email === 'boom') {
                throw data({ err: 'fatal' }, { status: 422 });
              }
              return data({ fieldError: 'Invalid email' }, { status: 400 });
            },
            Component: mount<RouteProps>(() => {
              const ad = useActionData<{ fieldError?: string }>();
              return ({ loaderData, actionData }) => (
                <section>
                  <span>{String(loaderData)}</span>
                  <strong id="prop">
                    {(actionData as { fieldError?: string } | undefined)
                      ?.fieldError || ''}
                  </strong>
                  <em id="hook">{ad.value?.fieldError || ''}</em>
                </section>
              );
            }),
          },
        ],
      },
    ];

    const handler = createStaticHandler(routes, { basename: '/app' });

    // 1. Validation error returned via data(..., 400): action runs, then loaders run as GET preserving cookies
    const formBody = new URLSearchParams({ email: 'bad' });
    const ctx = (await handler.query(
      new Request('http://localhost/app/signup', {
        method: 'POST',
        headers: { Cookie: 'session=xyz' },
        body: formBody,
      })
    )) as StaticHandlerContext;

    expect(ctx.statusCode).toBe(400);
    expect(loaderMethods).toEqual(['GET', 'GET']);
    expect(loaderCookies).toEqual(['session=xyz']);
    expect(ctx.actionData).toEqual({
      signup: { fieldError: 'Invalid email' },
    });

    const html = renderToString(<StaticRouterProvider context={ctx} />);
    expect(html).toContain('<strong id="prop">Invalid email</strong>');
    expect(html).toContain('<em id="hook">Invalid email</em>');

    // Hydrate with serialized hydrationData — actionData survives hydration
    const hydrationData = JSON.parse(serializeHydrationData(ctx));
    expect(hydrationData.actionData).toEqual({
      signup: { fieldError: 'Invalid email' },
    });
    const host = document.createElement('div');
    host.innerHTML = html;
    document.body.appendChild(host);
    const clientRouter = createMemoryRouter(routes, {
      basename: '/app',
      initialEntries: ['/app/signup'],
      hydrationData,
    });
    const unmount = hydration(<RouterProvider router={clientRouter} />, host);
    expect(host.querySelector('#prop')?.textContent).toBe('Invalid email');
    expect(host.querySelector('#hook')?.textContent).toBe('Invalid email');
    unmount();
    host.remove();
    clientRouter.dispose();

    // 2. SSR POST redirect preserves basename and Set-Cookie
    const redir = await handler.query(
      new Request('http://localhost/app/signup', {
        method: 'POST',
        body: new URLSearchParams({ email: 'ok@example.com' }),
      })
    );
    expect(redir).toBeInstanceOf(Response);
    expect((redir as Response).status).toBe(302);
    expect((redir as Response).headers.get('Location')).toBe('/app/welcome');
    expect((redir as Response).headers.get('Set-Cookie')).toBe('auth=1');

    // 3. SSR POST thrown error renders ErrorBoundary with 422
    const errCtx = (await handler.query(
      new Request('http://localhost/app/signup', {
        method: 'POST',
        body: new URLSearchParams({ email: 'boom' }),
      })
    )) as StaticHandlerContext;
    expect(errCtx.statusCode).toBe(422);
    expect(errCtx.actionData).toBeNull();
    const errHtml = renderToString(<StaticRouterProvider context={errCtx} />);
    expect(errHtml).toContain('err:422');
  });

  it('strips server action and node:fs imports in client Vite build when serverLoaders: true while keeping SSR action', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lithent-router-action-split-'));
    const write = (file: string, text: string) => {
      mkdirSync(join(dir, file, '..'), { recursive: true });
      writeFileSync(join(dir, file), text);
    };
    try {
      write(
        'package.json',
        JSON.stringify({ name: 'split-act', type: 'module' })
      );
      write('src/root.tsx', 'export default () => null;\n');
      write(
        'src/routes.ts',
        "import { route } from '@lithent/router/routes';\nexport default [route('save', 'routes/save.tsx')];\n"
      );
      write(
        'src/routes/save.tsx',
        [
          "import { basename } from 'node:path';",
          'const SERVER_TOKEN = "ONLY_ON_SERVER_ACTION_SECRET";',
          'export async function action({ request }: { request: Request }) {',
          '  const fd = await request.formData();',
          '  return { saved: basename(String(fd.get("file"))) + ":" + SERVER_TOKEN };',
          '}',
          'export default () => "save-ui";',
        ].join('\n')
      );
      write(
        'src/entry.ts',
        `import routes from '${ROUTES_MODULE}';\n(globalThis as { r?: unknown }).r = routes;\nexport default routes;\n`
      );

      const common = {
        root: dir,
        configFile: false as const,
        logLevel: 'silent' as const,
        resolve: {
          alias: {
            '@lithent/router/routes': resolve(__dirname, '../routes.ts'),
          },
        },
        plugins: [lithentRouter({ serverLoaders: true })],
      };

      await build({
        ...common,
        build: {
          outDir: 'dist/client',
          rollupOptions: { input: join(dir, 'src/entry.ts') },
        },
      });

      const manifest: RouteManifest = JSON.parse(
        readFileSync(join(dir, 'dist/client', MANIFEST_FILE), 'utf8')
      );
      const clientChunk = readFileSync(
        join(dir, 'dist/client', manifest['routes/save'].file),
        'utf8'
      );
      expect(clientChunk).not.toContain('ONLY_ON_SERVER_ACTION_SECRET');
      expect(clientChunk).not.toContain('node:path');
      expect(clientChunk).toContain('hasServerAction');

      await build({
        ...common,
        build: {
          outDir: 'dist/server',
          ssr: true,
          minify: false,
          rollupOptions: {
            input: join(dir, 'src/entry.ts'),
            external: ['node:path'],
          },
        },
      });
      const { readdirSync } = await import('node:fs');
      const serverAssets = join(dir, 'dist/server/assets');
      const serverChunk = readdirSync(serverAssets)
        .filter(f => f.endsWith('.js'))
        .map(f => readFileSync(join(serverAssets, f), 'utf8'))
        .join('\n');
      expect(serverChunk).toContain('ONLY_ON_SERVER_ACTION_SECRET');
      expect(serverChunk).toContain('node:path');
      expect(serverChunk).toContain('action');
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('handles basename DOM <Form> submissions via useSubmit and submit() without double-prepending basename', async () => {
    const hits: string[] = [];
    let formSubmit: ReturnType<typeof useSubmit> | undefined;

    const routes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        Component: mount(() => () => (
          <div>
            <Outlet />
          </div>
        )),
        children: [
          {
            id: 'idx',
            index: true,
            action: async ({ request }) => {
              const fd = await request.formData();
              hits.push(`idx:${fd.get('v')}`);
              return { from: 'idx', v: fd.get('v') };
            },
            Component: mount(() => {
              const submitForm = useSubmit();
              formSubmit = submitForm;
              const ad = useActionData<{ from: string; v: string }>();
              return () => (
                <div>
                  <Form method="post" data-testid="post-form">
                    <input name="v" value="from-index" />
                    <button type="submit">Send</button>
                  </Form>
                  <Form method="get" action="/search" data-testid="get-form">
                    <input name="q" value="hello" />
                  </Form>
                  <span data-testid="res">
                    {ad.value ? `${ad.value.from}:${ad.value.v}` : 'none'}
                  </span>
                </div>
              );
            }),
          },
          {
            id: 'search',
            path: 'search',
            action: async ({ request }) => {
              const fd = await request.formData();
              hits.push(`search:${fd.get('k')}`);
              return { from: 'search', k: fd.get('k') };
            },
            Component: mount(() => {
              const loc = useLocation();
              return () => (
                <div data-testid="search">
                  {loc.value.pathname}
                  {loc.value.search}
                </div>
              );
            }),
          },
        ],
      },
    ];

    const router = createMemoryRouter(routes, {
      basename: '/app',
      initialEntries: ['/app/'],
    });
    const { container, unmount } = render(<RouterProvider router={router} />);

    try {
      const formEl = container.querySelector(
        '[data-testid="post-form"]'
      ) as HTMLFormElement;
      const getFormEl = container.querySelector(
        '[data-testid="get-form"]'
      ) as HTMLFormElement;
      expect(formEl.getAttribute('action')).toBe('/app?index');
      expect(getFormEl.getAttribute('action')).toBe('/app/search');

      // 1. useSubmit(formEl) on a DOM <Form> with basename="/app"
      await act(() => formSubmit!(formEl));
      expect(hits).toEqual(['idx:from-index']);
      expect(router.state.errors).toBeNull();
      expect(container.querySelector('[data-testid="res"]')?.textContent).toBe(
        'idx:from-index'
      );

      // 2. Direct submit(router, formEl) with basename="/app"
      await act(() => submit(router, formEl));
      expect(hits).toEqual(['idx:from-index', 'idx:from-index']);
      expect(router.state.errors).toBeNull();

      // 3. GET <Form action="/search"> submitted via submit(router, getFormEl)
      await act(() => submit(router, getFormEl));
      expect(router.state.location.pathname).toBe('/app/search');
      expect(router.state.location.search).toBe('?q=hello');
      expect(
        container.querySelector('[data-testid="search"]')?.textContent
      ).toBe('/search?q=hello');
    } finally {
      unmount();
      router.dispose();
    }
  });

  it('does not duplicate fields or include unchecked checkboxes when passing a non-submit input to submit()', async () => {
    let received: Array<[string, string]> = [];
    const router = createMemoryRouter(
      [
        {
          id: 'save',
          path: '/',
          action: async ({ request }) => {
            const fd = await request.formData();
            received = Array.from(fd.entries()).map(([k, v]) => [k, String(v)]);
            return { ok: true };
          },
          Component: mount(() => () => <div />),
        },
      ],
      { initialEntries: ['/'] }
    );

    const form = document.createElement('form');
    form.setAttribute('method', 'post');
    const textInput = document.createElement('input');
    textInput.name = 'title';
    textInput.value = 'Note';
    const uncheckedBox = document.createElement('input');
    uncheckedBox.type = 'checkbox';
    uncheckedBox.name = 'done';
    uncheckedBox.value = 'yes';
    uncheckedBox.checked = false;
    form.appendChild(textInput);
    form.appendChild(uncheckedBox);
    document.body.appendChild(form);

    try {
      await submit(router, textInput);
      expect(received).toEqual([['title', 'Note']]);

      await submit(router, uncheckedBox);
      expect(received).toEqual([['title', 'Note']]);

      uncheckedBox.checked = true;
      await submit(router, uncheckedBox);
      expect(received).toEqual([
        ['title', 'Note'],
        ['done', 'yes'],
      ]);
    } finally {
      form.remove();
      router.dispose();
    }
  });

  it('resolves actions across pathless layouts, handles ?index=2&index, targets layout pathnameBase on <Form>, preserves ?_data= POST headers, and skips target="_blank"', async () => {
    const called: string[] = [];
    const routes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        action: async () => {
          called.push('root');
          return data(
            { hit: 'root' },
            { headers: { 'Set-Cookie': 'action_ck=1' } }
          );
        },
        Component: mount(() => () => (
          <div>
            <Outlet />
          </div>
        )),
        children: [
          {
            id: 'auth',
            Component: mount(() => () => (
              <div>
                <Outlet />
              </div>
            )),
            children: [
              {
                id: 'auth-index',
                index: true,
                action: async () => {
                  called.push('auth-index');
                  return { hit: 'auth-index' };
                },
                Component: mount(() => () => <p>home</p>),
              },
            ],
          },
          {
            id: 'dashboard',
            path: 'dashboard',
            action: async () => {
              called.push('dashboard');
              return { hit: 'dashboard' };
            },
            Component: mount(() => () => (
              <div>
                <Form method="post" data-testid="layout-form">
                  <button type="submit">Layout Save</button>
                </Form>
                <Form method="post" target="_blank" data-testid="blank-form">
                  <button type="submit">External</button>
                </Form>
                <Outlet />
              </div>
            )),
            children: [
              {
                id: 'settings',
                path: 'settings',
                action: async () => {
                  called.push('settings');
                  return { hit: 'settings' };
                },
                Component: mount(() => () => <p>settings</p>),
              },
            ],
          },
        ],
      },
    ];

    // 1. Pathless layout: POST / hits root (layout), POST /?index and POST /?index=2&index hit auth-index
    const router = createMemoryRouter(routes, {
      initialEntries: ['/'],
    });
    await submit(router, { a: '1' }, { method: 'post', action: '/' });
    expect(called).toEqual(['root']);

    await submit(router, { a: '2' }, { method: 'post', action: '/?index' });
    expect(called).toEqual(['root', 'auth-index']);

    await submit(
      router,
      { a: '3' },
      { method: 'post', action: '/?index=2&index' }
    );
    expect(called).toEqual(['root', 'auth-index', 'auth-index']);

    // 2. Layout <Form method="post"> without action while on child /dashboard/settings targets /dashboard
    await router.navigate('/dashboard/settings');
    const { container, unmount } = render(<RouterProvider router={router} />);
    try {
      const layoutForm = container.querySelector(
        '[data-testid="layout-form"]'
      ) as HTMLFormElement;
      expect(layoutForm.getAttribute('action')).toBe('/dashboard');
      await act(async () => {
        layoutForm.dispatchEvent(
          new Event('submit', { bubbles: true, cancelable: true })
        );
        await Promise.resolve();
        await Promise.resolve();
      });
      expect(called[called.length - 1]).toBe('dashboard');

      // 3. <Form target="_blank"> is not intercepted by the router
      const blankForm = container.querySelector(
        '[data-testid="blank-form"]'
      ) as HTMLFormElement;
      const blankEvent = new Event('submit', {
        bubbles: true,
        cancelable: true,
      });
      blankForm.dispatchEvent(blankEvent);
      expect(blankEvent.defaultPrevented).toBe(false);
    } finally {
      unmount();
      router.dispose();
    }

    // 4. Non-redirect data(..., { headers }) preserves Set-Cookie on ?_data= POST
    const handler = createStaticHandler(routes);
    const dataRes = (await handler.query(
      new Request('http://localhost/?_data=root', {
        method: 'POST',
        body: new URLSearchParams({ ok: '1' }),
      })
    )) as Response;
    expect(dataRes).toBeInstanceOf(Response);
    expect(dataRes.headers.get('Set-Cookie')).toBe('action_ck=1');
    expect(await dataRes.json()).toEqual({
      __lithentData: true,
      actionData: { root: { hit: 'root' } },
      errors: null,
    });
  });
});
