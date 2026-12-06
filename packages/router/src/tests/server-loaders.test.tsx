import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { build } from 'vite';
import { h, mount, nextTick, render } from 'lithent';
import {
  Outlet,
  RouterProvider,
  createMemoryRouter,
  data,
  isRouteErrorResponse,
  redirect,
} from '../index';
import type {
  ClientLoaderFunction,
  RouteErrorBoundaryProps,
  RouteObject,
  RouteProps,
} from '../index';
import { createStaticHandler } from '../server';
import lithentRouter from '../vite';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};

describe('server-only loaders, ?_data= batching, and clientLoader (DC-31, #151)', () => {
  it('batches multiple hasServerLoader routes into a single ?_data= request and strips _data from loader request.url', async () => {
    const serverCalls: string[] = [];
    let seenUrl = '';

    const serverRoutes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        loader: () => {
          serverCalls.push('root');
          return 'ROOT';
        },
        children: [
          {
            id: 'cat',
            path: ':category',
            loader: ({ params, request }) => {
              serverCalls.push(`cat:${params.category}`);
              seenUrl = request.url;
              return { cat: params.category!.toUpperCase() };
            },
            children: [
              {
                id: 'item',
                path: ':item',
                loader: ({ params }) => {
                  serverCalls.push(`item:${params.item}`);
                  return { item: params.item! };
                },
              },
            ],
          },
        ],
      },
    ];

    const handler = createStaticHandler(serverRoutes);
    const fetchedUrls: string[] = [];
    const mockFetch: typeof globalThis.fetch = async (input, init) => {
      const req = new Request(
        typeof input === 'string' ? input : (input as URL).href,
        init
      );
      fetchedUrls.push(req.url);
      const res = await handler.query(req);
      if (!(res instanceof Response)) {
        throw new Error('Expected Response for ?_data= request');
      }
      return res;
    };

    // Client routes mirror split modules: no `loader`, only `hasServerLoader: true`
    const clientRoutes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        hasServerLoader: true,
        Component: mount(() => () => <Outlet />),
        children: [
          {
            id: 'cat',
            path: ':category',
            hasServerLoader: true,
            Component: mount<RouteProps>(() => props => (
              <section>
                <h1>{(props.loaderData as { cat: string }).cat}</h1>
                <Outlet />
              </section>
            )),
            children: [
              {
                id: 'item',
                path: ':item',
                hasServerLoader: true,
                Component: mount<RouteProps>(() => props => (
                  <p>{(props.loaderData as { item: string }).item}</p>
                )),
              },
            ],
          },
        ],
      },
    ];

    const router = createMemoryRouter(clientRoutes, {
      initialEntries: ['/'],
      hydrationData: { loaderData: { root: 'ROOT' } },
      fetch: mockFetch,
    });
    await router.ready();
    cleanups.push(() => router.dispose());

    expect(fetchedUrls).toEqual([]);
    expect(serverCalls).toEqual([]);

    await router.navigate('/pasta/carbonara');

    // Both cat and item were coalesced into ONE ?_data= request; root was kept from hydration.
    expect(fetchedUrls).toHaveLength(1);
    expect(fetchedUrls[0]).toContain('_data=cat%2Citem');
    expect(serverCalls).toEqual(['cat:pasta', 'item:carbonara']);
    expect(seenUrl).toBe('http://localhost/pasta/carbonara');
    expect(router.state.loaderData).toEqual({
      root: 'ROOT',
      cat: { cat: 'PASTA' },
      item: { item: 'carbonara' },
    });

    // Search change re-runs all matched loaders in ONE batch and strips _data from request.url
    await router.navigate('/pasta/carbonara?sort=asc');
    expect(fetchedUrls).toHaveLength(2);
    expect(fetchedUrls[1]).toContain('sort=asc');
    expect(fetchedUrls[1]).toContain('_data=root%2Ccat%2Citem');
    expect(seenUrl).toBe('http://localhost/pasta/carbonara?sort=asc');
  });

  it('propagates redirects and revived RouteErrorResponse / Error from ?_data= responses', async () => {
    const serverRoutes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        children: [
          {
            id: 'old',
            path: 'old',
            loader: () => redirect('/dest'),
          },
          {
            id: 'dest',
            path: 'dest',
            loader: () => 'ARRIVED',
          },
          {
            id: 'missing',
            path: 'missing',
            loader: () => {
              throw data('not here', { status: 404, statusText: 'Not Found' });
            },
          },
          {
            id: 'boom',
            path: 'boom',
            loader: () => {
              throw new Error('server exploded');
            },
          },
        ],
      },
    ];
    const handler = createStaticHandler(serverRoutes, { basename: '/app' });
    const mockFetch: typeof globalThis.fetch = async (input, init) => {
      const res = await handler.query(new Request(String(input), init));
      return res as Response;
    };

    const ErrorBoundary = mount<RouteErrorBoundaryProps>(() => ({ error }) => (
      <em class="err">
        {isRouteErrorResponse(error)
          ? `${error.status}:${error.data}`
          : (error as Error).message}
      </em>
    ));

    const clientRoutes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        ErrorBoundary,
        Component: mount(() => () => <Outlet />),
        children: [
          { id: 'old', path: 'old', hasServerLoader: true },
          {
            id: 'dest',
            path: 'dest',
            hasServerLoader: true,
            Component: mount<RouteProps>(() => props => (
              <b>{String(props.loaderData)}</b>
            )),
          },
          { id: 'missing', path: 'missing', hasServerLoader: true },
          { id: 'boom', path: 'boom', hasServerLoader: true },
        ],
      },
    ];

    const router = createMemoryRouter(clientRoutes, {
      basename: '/app',
      initialEntries: ['/app/dest'],
      hydrationData: { loaderData: { dest: 'INITIAL' } },
      fetch: mockFetch,
    });
    await router.ready();

    const host = document.createElement('div');
    document.body.appendChild(host);
    const unmount = render(<RouterProvider router={router} />, host);
    cleanups.push(() => {
      unmount();
      host.remove();
      router.dispose();
    });
    await settle();

    // Server redirect via ?_data=
    await router.navigate('/old');
    await settle();
    expect(router.state.location.pathname).toBe('/app/dest');
    expect(host.querySelector('b')!.textContent).toBe('ARRIVED');

    // Server 404 RouteErrorResponse revived
    await router.navigate('/missing');
    await settle();
    expect(isRouteErrorResponse(router.state.errors?.root)).toBe(true);
    expect(host.querySelector('.err')!.textContent).toBe('404:not here');

    // Server Error revived
    await router.navigate('/boom');
    await settle();
    expect(router.state.errors?.root).toBeInstanceOf(Error);
    expect(host.querySelector('.err')!.textContent).toBe('server exploded');
  });

  it('supports clientLoader with serverLoader(), browser-only clientLoader, and 0.1.0 local loader fallback', async () => {
    const serverRoutes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        children: [
          {
            id: 'combined',
            path: 'combined',
            loader: () => ({ fromServer: 10 }),
          },
          {
            id: 'client-only',
            path: 'client-only',
            loader: () => {
              throw new Error('should not be called');
            },
          },
        ],
      },
    ];
    const handler = createStaticHandler(serverRoutes);
    const fetchSpy = vi.fn(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        return (await handler.query(
          new Request(String(input), init)
        )) as Response;
      }
    );

    const combinedClient: ClientLoaderFunction<
      () => { fromServer: number }
    > = async ({ serverLoader }) => {
      const s = await serverLoader();
      return { total: s.fromServer + 5 };
    };

    const clientRoutes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        children: [
          {
            id: 'combined',
            path: 'combined',
            hasServerLoader: true,
            clientLoader: combinedClient as ClientLoaderFunction<never>,
          },
          {
            id: 'client-only',
            path: 'client-only',
            hasServerLoader: true,
            clientLoader: () => ({ browserOnly: true }),
          },
          {
            id: 'local-010',
            path: 'local-010',
            // 0.1.0 style local loader + clientLoader
            loader: () => ({ local: 42 }),
            clientLoader: async ({ serverLoader }) => ({
              wrapped: await serverLoader(),
            }),
          },
        ],
      },
    ];

    const router = createMemoryRouter(clientRoutes, {
      initialEntries: ['/'],
      hydrationData: { loaderData: {} },
      fetch: fetchSpy as unknown as typeof globalThis.fetch,
    });
    await router.ready();
    cleanups.push(() => router.dispose());

    // clientLoader calls serverLoader() -> 1 fetch
    await router.navigate('/combined');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(router.state.loaderData.combined).toEqual({ total: 15 });

    // clientLoader skips serverLoader() -> 0 additional fetches
    await router.navigate('/client-only');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(router.state.loaderData['client-only']).toEqual({
      browserOnly: true,
    });

    // 0.1.0 local loader invoked directly via serverLoader() -> 0 fetches
    await router.navigate('/local-010');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(router.state.loaderData['local-010']).toEqual({
      wrapped: { local: 42 },
    });
  });

  it('runs clientLoader.hydrate = true on initial hydration with HydrateFallback and cached serverLoader()', async () => {
    let finishClient!: (val: string) => void;
    const fetchSpy = vi.fn();

    const hydrateLoader: ClientLoaderFunction<() => string> = async ({
      serverLoader,
    }) => {
      const serverVal = await serverLoader();
      const extra = await new Promise<string>(resolve => {
        finishClient = resolve;
      });
      return `${serverVal}+${extra}`;
    };
    hydrateLoader.hydrate = true;

    const routes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        hasServerLoader: true,
        Component: mount(() => () => <Outlet />),
        children: [
          {
            id: 'page',
            index: true,
            hasServerLoader: true,
            clientLoader: hydrateLoader as ClientLoaderFunction<never>,
            HydrateFallback: mount(() => () => <p class="fb">hydrating...</p>),
            Component: mount<RouteProps>(() => props => (
              <p class="val">{String(props.loaderData)}</p>
            )),
          },
        ],
      },
    ];

    const router = createMemoryRouter(routes, {
      initialEntries: ['/'],
      hydrationData: { loaderData: { root: 'ROOT', page: 'SSR' } },
      fetch: fetchSpy as unknown as typeof globalThis.fetch,
    });

    const host = document.createElement('div');
    document.body.appendChild(host);
    const unmount = render(<RouterProvider router={router} />, host);
    cleanups.push(() => {
      unmount();
      host.remove();
      router.dispose();
    });
    await settle();

    // While clientLoader.hydrate is pending, HydrateFallback is rendered
    expect(host.querySelector('.fb')!.textContent).toBe('hydrating...');

    finishClient('CLIENT');
    await router.ready();
    await settle();

    expect(host.querySelector('.val')!.textContent).toBe('SSR+CLIENT');
    expect(router.state.loaderData.root).toBe('ROOT');
    // serverLoader() returned SSR hydrationData with zero network requests
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('strips server loader and server-only imports in client Vite build when serverLoaders: true', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lithent-router-split-'));
    cleanups.push(() => rmSync(dir, { recursive: true, force: true }));

    mkdirSync(join(dir, 'src/routes'), { recursive: true });
    writeFileSync(
      join(dir, 'src/routes.ts'),
      `export default [{ path: '/', file: 'routes/home.tsx' }];\n`
    );
    writeFileSync(
      join(dir, 'src/root.tsx'),
      `export default function Root() { return null; }\n`
    );
    writeFileSync(join(dir, 'src/style.css'), `body { color: tomato; }\n`);
    writeFileSync(
      join(dir, 'src/server-secret.ts'),
      `import { readFileSync } from 'node:fs';
export const readSecret = () => 'SERVER_ONLY_SECRET_' + typeof readFileSync;\n`
    );
    writeFileSync(
      join(dir, 'src/shared.ts'),
      `export const CLIENT_TAG = 'CLIENT_OK';\n`
    );
    writeFileSync(
      join(dir, 'src/routes/home.tsx'),
      `import '../style.css';
import { readFileSync } from 'node:fs';
import { readSecret } from '../server-secret';
import { CLIENT_TAG } from '../shared';

const helperOnlyForLoader = () => readSecret() + typeof readFileSync;

export const loader = async () => {
  return { secret: helperOnlyForLoader(), marker: 'SECRET_LOADER_BODY' };
};

export const clientLoader = async ({ serverLoader }: { serverLoader: () => Promise<unknown> }) => {
  return serverLoader();
};

export default function Home() {
  return CLIENT_TAG;
}
`
    );
    writeFileSync(
      join(dir, 'src/entry.ts'),
      `import routes from 'virtual:lithent-router/routes';
(globalThis as Record<string, unknown>).__routes = routes;
`
    );

    // 1. Client build with serverLoaders: true succeeds even though home.tsx imports node:fs
    const clientOut = join(dir, 'dist-client');
    await build({
      root: dir,
      logLevel: 'silent',
      plugins: [lithentRouter({ serverLoaders: true })],
      build: {
        outDir: clientOut,
        minify: false,
        rollupOptions: {
          input: join(dir, 'src/entry.ts'),
        },
      },
    });

    const manifest = JSON.parse(
      readFileSync(join(clientOut, 'lithent-router-manifest.json'), 'utf8')
    );
    const homeChunk = readFileSync(
      join(clientOut, manifest['routes/home'].file),
      'utf8'
    );
    expect(homeChunk).not.toContain('node:fs');
    expect(homeChunk).not.toContain('SERVER_ONLY_SECRET_');
    expect(homeChunk).not.toContain('SECRET_LOADER_BODY');
    expect(homeChunk).not.toContain('helperOnlyForLoader');
    expect(homeChunk).toContain('hasServerLoader');
    expect(homeChunk).toContain('clientLoader');
    expect(homeChunk).toContain('CLIENT_OK');
    // Side-effect CSS import is preserved!
    expect(manifest['routes/home'].css.length).toBeGreaterThan(0);

    // 2. Server build keeps the real loader and server-only code intact
    const serverOut = join(dir, 'dist-server');
    await build({
      root: dir,
      logLevel: 'silent',
      plugins: [lithentRouter({ serverLoaders: true })],
      build: {
        ssr: true,
        outDir: serverOut,
        minify: false,
        rollupOptions: {
          input: join(dir, 'src/entry.ts'),
          external: ['node:fs'],
        },
      },
    });
    const { readdirSync, statSync } = await import('node:fs');
    const collectJs = (folder: string): string[] =>
      readdirSync(folder).flatMap(name => {
        const full = join(folder, name);
        return statSync(full).isDirectory()
          ? collectJs(full)
          : /\.[cm]?js$/.test(name)
            ? [readFileSync(full, 'utf8')]
            : [];
      });
    const allServerCode = collectJs(serverOut).join('\n');
    expect(allServerCode).toContain('SECRET_LOADER_BODY');
    expect(allServerCode).toContain('SERVER_ONLY_SECRET_');
  });
});
