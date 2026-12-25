// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  mkdirSync,
  existsSync,
  readdirSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build, createServer, normalizePath } from 'vite';
import { index, layout, prefix, route } from '../routes';
import lithentRouter, { MANIFEST_FILE, ROUTES_MODULE } from '../vite';
import type { RouteManifest } from '../vite';
import { createStaticHandler, routeAssets } from '../server';
import type { StaticHandlerContext } from '../server';
import { createMemoryRouter } from '../router';
import type { RouteObject } from '../router';

describe('routes config helpers (React Router names)', () => {
  it('route, index, layout and prefix describe the routes', () => {
    expect(
      route(':category', 'routes/category.tsx', [index('routes/list.tsx')])
    ).toEqual({
      path: ':category',
      file: 'routes/category.tsx',
      children: [{ index: true, file: 'routes/list.tsx' }],
    });
    expect(route('about', 'routes/about.tsx', { id: 'about-page' })).toEqual({
      path: 'about',
      file: 'routes/about.tsx',
      id: 'about-page',
    });
    expect(layout('routes/shell.tsx', [route('a', 'routes/a.tsx')])).toEqual({
      file: 'routes/shell.tsx',
      children: [{ path: 'a', file: 'routes/a.tsx' }],
    });
    expect(
      prefix('blog', [
        index('routes/blog.tsx'),
        route(':slug', 'routes/post.tsx'),
        layout('routes/side.tsx', [route('tags', 'routes/tags.tsx')]),
      ])
    ).toEqual([
      { index: true, file: 'routes/blog.tsx', path: 'blog' },
      { path: 'blog/:slug', file: 'routes/post.tsx' },
      {
        file: 'routes/side.tsx',
        children: [{ path: 'blog/tags', file: 'routes/tags.tsx' }],
      },
    ]);
  });
});

describe('the Vite plugin, on a small project', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lithent-router-'));
  const alias = {
    '@lithent/router/routes': resolve(__dirname, '../routes.ts'),
  };
  const write = (file: string, text: string) => {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), text);
  };

  beforeAll(() => {
    write(
      'src/root.tsx',
      "export default () => null;\nexport const loader = () => 'root data';\n"
    );
    write(
      'src/routes.ts',
      [
        "import { index, route } from '@lithent/router/routes';",
        '// A hand-made rule mixed with the helpers (DESIGN §10.1).',
        "const mine = () => [route('about', 'routes/about.tsx')];",
        'export default [',
        "  index('routes/home.tsx'),",
        "  route(':category', 'routes/category.tsx', [route(':recipe', 'routes/recipe.tsx')]),",
        '  ...mine(),',
        '];',
      ].join('\n')
    );
    write(
      'src/shared.ts',
      'export const shared = (name: string) => `shared ${name}`;\n'
    );
    write(
      'src/routes/home.tsx',
      "import { shared } from '../shared';\nexport default () => shared('home');\nexport const handle = 'home';\n"
    );
    write('src/routes/category.css', '.category { color: red }\n');
    write(
      'src/routes/category.tsx',
      "import './category.css';\nexport default () => null;\nexport const loader = ({ params }: { params: { category: string } }) => `category ${params.category}`;\n"
    );
    write(
      'src/routes/recipe.tsx',
      "import { shared } from '../shared';\nexport default () => shared('recipe');\nexport const loader = () => 'recipe data';\n"
    );
    write('src/routes/about.tsx', 'export default () => null;\n');
    // An app build drops the entry's exports: the routes are used, as a
    // client entry hands them to createBrowserRouter.
    write(
      'src/entry.ts',
      `import routes from '${ROUTES_MODULE}';\n(globalThis as { routes?: unknown }).routes = routes;\nexport default routes;\n`
    );
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const options = (more: Record<string, unknown>) => ({
    root: dir,
    configFile: false as const,
    logLevel: 'silent' as const,
    resolve: { alias },
    plugins: [lithentRouter()],
    ...more,
  });

  it('puts every route module in its own chunk and writes a manifest with imports and CSS', async () => {
    await build(
      options({
        build: {
          outDir: 'dist/client',
          rollupOptions: { input: join(dir, 'src/entry.ts') },
        },
      })
    );
    const manifest: RouteManifest = JSON.parse(
      readFileSync(join(dir, 'dist/client', MANIFEST_FILE), 'utf8')
    );
    expect(Object.keys(manifest).sort()).toEqual([
      'root',
      'routes/about',
      'routes/category',
      'routes/home',
      'routes/recipe',
    ]);
    // The dev server names the files of the routes; a build has no use for it.
    const entry = readdirSync(join(dir, 'dist/client/assets')).find(file =>
      /^entry-.*\.js$/.test(file)
    )!;
    expect(
      readFileSync(join(dir, 'dist/client/assets', entry), 'utf8')
    ).not.toContain('src/routes');
    const files = new Set(Object.values(manifest).map(entry => entry.file));
    expect(files.size).toBe(5);
    files.forEach(file =>
      expect(existsSync(join(dir, 'dist/client', file))).toBe(true)
    );
    expect(manifest['routes/category'].css).toHaveLength(1);
    // home and recipe share a chunk: each lists it with what it loads.
    const shared = manifest['routes/home'].imports.filter(file =>
      manifest['routes/recipe'].imports.includes(file)
    );
    expect(shared.length).toBeGreaterThan(0);
  }, 60_000);

  it('builds for the server: the same routes, run by createStaticHandler', async () => {
    await build(
      options({
        build: { outDir: 'dist/server', ssr: join(dir, 'src/entry.ts') },
      })
    );
    const { default: routes } = (await import(
      pathToFileURL(join(dir, 'dist/server/entry.mjs')).href +
        `?t=${Date.now()}`
    ).catch(
      () => import(pathToFileURL(join(dir, 'dist/server/entry.js')).href)
    )) as {
      default: RouteObject[];
    };
    expect(routes[0].id).toBe('root');
    expect(routes[0].children!.map(r => r.id)).toEqual([
      'routes/home',
      'routes/category',
      'routes/about',
    ]);
    const context = (await createStaticHandler(routes).query(
      new Request('http://localhost/pasta/carbonara')
    )) as StaticHandlerContext;
    expect(context.statusCode).toBe(200);
    expect(context.loaderData).toEqual({
      root: 'root data',
      'routes/category': 'category pasta',
      'routes/recipe': 'recipe data',
    });
    const manifest: RouteManifest = JSON.parse(
      readFileSync(join(dir, 'dist/client', MANIFEST_FILE), 'utf8')
    );
    const assets = routeAssets(manifest, context);
    expect(assets.modules).toContain('/' + manifest['routes/recipe'].file);
    expect(assets.styles).toEqual(
      manifest['routes/category'].css.map(f => '/' + f)
    );
  }, 60_000);

  it('strips server action from client chunks while executing it in the built SSR bundle when serverLoaders: true (#149)', async () => {
    const splitDir = mkdtempSync(join(tmpdir(), 'lithent-router-act-e2e-'));
    const put = (file: string, text: string) => {
      mkdirSync(join(splitDir, file, '..'), { recursive: true });
      writeFileSync(join(splitDir, file), text);
    };
    try {
      put('package.json', JSON.stringify({ name: 'act-e2e', type: 'module' }));
      put('src/root.tsx', 'export default () => null;\n');
      put(
        'src/routes.ts',
        "import { route } from '@lithent/router/routes';\nexport default [route('save', 'routes/save.tsx')];\n"
      );
      put(
        'src/routes/save.tsx',
        [
          "import { basename } from 'node:path';",
          'const TOKEN = "ACTION_SERVER_ONLY_TOKEN";',
          'export async function action({ request }: { request: Request }) {',
          '  const fd = await request.formData();',
          '  return { saved: basename(String(fd.get("file"))) + ":" + TOKEN };',
          '}',
          'export default () => "ui";',
        ].join('\n')
      );
      put(
        'src/entry.ts',
        `import routes from '${ROUTES_MODULE}';\n(globalThis as { r?: unknown }).r = routes;\nexport default routes;\n`
      );
      const cfg = {
        root: splitDir,
        configFile: false as const,
        logLevel: 'silent' as const,
        resolve: { alias },
        plugins: [lithentRouter({ serverLoaders: true })],
      };
      await build({
        ...cfg,
        build: {
          outDir: 'dist/client',
          rollupOptions: { input: join(splitDir, 'src/entry.ts') },
        },
      });
      const manifest: RouteManifest = JSON.parse(
        readFileSync(join(splitDir, 'dist/client', MANIFEST_FILE), 'utf8')
      );
      const clientChunk = readFileSync(
        join(splitDir, 'dist/client', manifest['routes/save'].file),
        'utf8'
      );
      expect(clientChunk).not.toContain('ACTION_SERVER_ONLY_TOKEN');
      expect(clientChunk).not.toContain('node:path');
      expect(clientChunk).toContain('hasServerAction');

      await build({
        ...cfg,
        build: { outDir: 'dist/server', ssr: join(splitDir, 'src/entry.ts') },
      });
      const { default: serverRoutes } = (await import(
        pathToFileURL(join(splitDir, 'dist/server/entry.js')).href +
          `?t=${Date.now()}`
      )) as { default: RouteObject[] };

      const res = await createStaticHandler(serverRoutes).query(
        new Request('http://localhost/save?_data=routes/save', {
          method: 'POST',
          body: new URLSearchParams({ file: '/a/b/c.txt' }),
        })
      );
      expect(res).toBeInstanceOf(Response);
      expect(await (res as Response).json()).toEqual({
        __lithentData: true,
        actionData: {
          'routes/save': { saved: 'c.txt:ACTION_SERVER_ONLY_TOKEN' },
        },
        errors: null,
      });
    } finally {
      rmSync(splitDir, { recursive: true, force: true });
    }
  }, 60_000);

  it('makes Vite SSR and Vitest load the router and lithent/* subpaths through the app, so they follow the lithent alias (#154)', async () => {
    const config = (lithentRouter().config as () => Record<string, any>)();
    expect(config.ssr.noExternal).toEqual(
      expect.arrayContaining(['@lithent/router', 'lithent'])
    );
    expect(config.test.server.deps.inline).toEqual(
      expect.arrayContaining(['@lithent/router', 'lithent'])
    );

    const fixture = mkdtempSync(join(tmpdir(), 'lithent-router-alias-'));
    const put = (file: string, text: string) => {
      mkdirSync(join(fixture, file, '..'), { recursive: true });
      writeFileSync(join(fixture, file), text);
    };
    try {
      put(
        'package.json',
        JSON.stringify({ name: 'alias-app', type: 'module' })
      );
      put(
        'node_modules/lithent/package.json',
        JSON.stringify({
          name: 'lithent',
          type: 'module',
          exports: {
            '.': './index.mjs',
            './ssr': './ssr.mjs',
            './helper': './helper.mjs',
            './test': './test.mjs',
          },
        })
      );
      put('node_modules/lithent/index.mjs', "export const core = 'base';\n");
      put(
        'node_modules/lithent/ssr.mjs',
        "import { core } from 'lithent';\nexport const ssrCore = core;\n"
      );
      put(
        'node_modules/lithent/helper.mjs',
        "import { core } from 'lithent';\nexport const helperCore = core;\n"
      );
      put(
        'node_modules/lithent/test.mjs',
        "import { core } from 'lithent';\nexport const testCore = core;\n"
      );
      put(
        'node_modules/lithent-concurrent/package.json',
        JSON.stringify({
          name: 'lithent-concurrent',
          type: 'module',
          exports: { '.': './index.mjs' },
        })
      );
      put(
        'node_modules/lithent-concurrent/index.mjs',
        "export const core = 'concurrent';\n"
      );
      put('src/root.tsx', 'export default () => null;\n');
      put('src/routes.ts', 'export default [];\n');
      put(
        'src/entry-ssr.mjs',
        [
          "import { core } from 'lithent';",
          "import { ssrCore } from 'lithent/ssr';",
          "import { helperCore } from 'lithent/helper';",
          "import { testCore } from 'lithent/test';",
          'export const cores = { app: core, ssr: ssrCore, helper: helperCore, test: testCore };',
        ].join('\n')
      );

      const concurrentAlias = [
        { find: /^lithent$/, replacement: 'lithent-concurrent' },
      ];

      // 1. Vite dev server SSR (ssrLoadModule)
      const server = await createServer({
        root: fixture,
        configFile: false,
        logLevel: 'silent',
        resolve: { alias: concurrentAlias },
        plugins: [lithentRouter()],
        server: { middlewareMode: true },
        appType: 'custom',
      });
      try {
        const mod = await server.ssrLoadModule('/src/entry-ssr.mjs');
        expect(mod.cores).toEqual({
          app: 'concurrent',
          ssr: 'concurrent',
          helper: 'concurrent',
          test: 'concurrent',
        });
      } finally {
        await server.close();
      }

      // 2. vite build --ssr
      await build({
        root: fixture,
        configFile: false,
        logLevel: 'silent',
        resolve: { alias: concurrentAlias },
        plugins: [lithentRouter()],
        build: {
          outDir: 'dist-ssr',
          ssr: join(fixture, 'src/entry-ssr.mjs'),
        },
      });
      const built = (await import(
        pathToFileURL(join(fixture, 'dist-ssr/entry-ssr.js')).href +
          `?t=${Date.now()}`
      )) as { cores: Record<string, string> };
      expect(built.cores).toEqual({
        app: 'concurrent',
        ssr: 'concurrent',
        helper: 'concurrent',
        test: 'concurrent',
      });
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  }, 60_000);

  it('in development, editing routes.ts reloads the page with the new routes', async () => {
    const server = await createServer(
      options({
        server: {
          middlewareMode: true,
          watch: { usePolling: true, interval: 20 },
        },
        appType: 'custom',
      })
    );
    const sent: unknown[] = [];
    const send = server.ws.send.bind(server.ws);
    server.ws.send = ((payload: unknown) => {
      sent.push(payload);
      return send(payload as never);
    }) as typeof server.ws.send;
    try {
      const before = (await server.ssrLoadModule(ROUTES_MODULE))
        .default as RouteObject[];
      expect(before[0].children).toHaveLength(3);
      const source = readFileSync(join(dir, 'src/routes.ts'), 'utf8');
      write(
        'src/routes.ts',
        source.replace(
          '  ...mine(),',
          "  ...mine(),\n  route('extra', 'routes/about.tsx', { id: 'extra' }),"
        )
      );
      const deadline = Date.now() + 10_000;
      while (
        !sent.some(p => (p as { type?: string }).type === 'full-reload') &&
        Date.now() < deadline
      ) {
        await new Promise(r => setTimeout(r, 50));
      }
      expect(sent).toContainEqual({ type: 'full-reload' });
      const after = (await server.ssrLoadModule(ROUTES_MODULE))
        .default as RouteObject[];
      expect(after[0].children!.map(r => r.id)).toContain('extra');
      write('src/routes.ts', source);
    } finally {
      await server.close();
    }
  }, 60_000);
});

describe('the Vite plugin with flatRoutes(), in development', () => {
  const dir = mkdtempSync(join(tmpdir(), 'lithent-router-flat-'));
  const alias = {
    '@lithent/router/routes': resolve(__dirname, '../routes.ts'),
    '@lithent/router/fs-routes': resolve(__dirname, '../fs-routes.ts'),
  };
  const write = (file: string, text = 'export default () => null;\n') => {
    mkdirSync(join(dir, file, '..'), { recursive: true });
    writeFileSync(join(dir, file), text);
  };
  const ROUTES = [
    "import { route } from '@lithent/router/routes';",
    "import { flatRoutes } from '@lithent/router/fs-routes';",
    "import { extra } from './extra';",
    'export default [...(await flatRoutes()), route(extra, "routes/_index.tsx", { id: "hand" })];',
  ].join('\n');

  beforeAll(() => {
    write('src/root.tsx');
    write('src/routes/_index.tsx');
    write('src/routes/concerts.tsx');
    write('src/routes/concerts.$city.tsx');
    write('src/extra.ts', "export const extra = 'by-hand';\n");
    write('src/routes.ts', ROUTES);
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  const ids = (routes: RouteObject[]): string[] =>
    routes.flatMap(r => [r.id!, ...ids(r.children || [])]);

  it('mixes flatRoutes() with hand-written routes, and follows files as they come and go', async () => {
    const server = await createServer({
      root: dir,
      configFile: false,
      logLevel: 'silent',
      resolve: { alias },
      plugins: [lithentRouter()],
      server: {
        middlewareMode: true,
        watch: { usePolling: true, interval: 20 },
      },
      appType: 'custom',
    });
    const sent: { type?: string; err?: { message: string } }[] = [];
    const send = server.ws.send.bind(server.ws);
    server.ws.send = ((payload: never) => {
      sent.push(payload);
      return send(payload);
    }) as typeof server.ws.send;
    const waitFor = async (type: string, from: number) => {
      const deadline = Date.now() + 10_000;
      while (Date.now() < deadline) {
        if (sent.slice(from).some(p => p.type === type)) return;
        await new Promise(r => setTimeout(r, 50));
      }
      throw new Error(`no ${type}`);
    };
    const routes = async () =>
      ids((await server.ssrLoadModule(ROUTES_MODULE)).default);
    try {
      expect(await routes()).toEqual([
        'root',
        'routes/concerts',
        'routes/concerts.$city',
        'routes/_index',
        'hand',
      ]);
      const [root] = (await server.ssrLoadModule(ROUTES_MODULE))
        .default as RouteObject[];
      const concerts = root.children!.find(r => r.id === 'routes/concerts')!;
      expect(concerts.path).toBe('concerts');
      expect(concerts.children![0].path).toBe(':city');

      // A new route file: picked up by flatRoutes(), the page reloads.
      let from = sent.length;
      write('src/routes/about.tsx');
      await waitFor('full-reload', from);
      expect(await routes()).toContain('routes/about');

      // A file that changes no route: no reload.
      from = sent.length;
      write('src/components/card.tsx');
      await new Promise(r => setTimeout(r, 500));
      expect(sent.slice(from).some(p => p.type === 'full-reload')).toBe(false);

      // A file routes.ts imports, edited: reload.
      from = sent.length;
      write('src/extra.ts', "export const extra = 'by-hand-2';\n");
      await waitFor('full-reload', from);

      // routes.ts broken while editing: the error is shown, the server stays.
      from = sent.length;
      write('src/routes.ts', 'export default [;\n');
      await waitFor('error', from);
      // Fixed again: reload. (The watcher drops a second change to the same
      // file within 50ms, so the fix is saved a little later, as a person would.)
      await new Promise(r => setTimeout(r, 100));
      from = sent.length;
      write('src/routes.ts', ROUTES);
      await waitFor('full-reload', from);
      expect(await routes()).toContain('hand');
    } finally {
      await server.close();
    }
  }, 60_000);
});

describe('route module updates in development (DC-25)', () => {
  type Hmr = {
    register: <T>(router: T) => T;
    revalidateRoutes: (ids: string[], reload: () => void) => void;
    routeModuleUpdated: (
      ids: string[],
      mod: Record<string, unknown>,
      ownSource: boolean,
      reload: () => void
    ) => void;
  };
  /** The browser module the plugin serves, a fresh copy each time. */
  const loadHmr = (): Hmr => {
    const load = lithentRouter().load as (id: string) => string;
    const code = load('\0virtual:lithent-router/hmr');
    return new Function(
      `${code.replaceAll('export const ', 'const ')}\nreturn { register, revalidateRoutes, routeModuleUpdated };`
    )();
  };
  // Two loaders made here have the same source: an edit elsewhere in the file.
  const loaderOf = (label: string, calls: string[]) => () => {
    calls.push(label);
    return label;
  };
  const setup = async (entry = '/a?q=1', basename?: string) => {
    const calls: string[] = [];
    const routes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        children: [
          {
            id: 'a',
            path: 'a',
            loader: loaderOf('a1', calls),
            handle: { title: () => 'A' },
          },
          { id: 'b', path: 'b', loader: loaderOf('b1', calls) },
        ],
      },
    ];
    const hmr = loadHmr();
    const router = hmr.register(
      createMemoryRouter(routes, { initialEntries: [entry], basename })
    );
    await router.ready();
    calls.length = 0;
    const reload = vi.fn();
    const settled = () =>
      new Promise<void>(done => {
        const check = () =>
          router.state.navigation.state === 'idle'
            ? setTimeout(done, 0)
            : setTimeout(check, 5);
        setTimeout(check, 0);
      });
    return { calls, router, hmr, reload, settled };
  };

  it('updates and removes HydrateFallback without re-running an unchanged loader', async () => {
    const { calls, router, hmr, reload, settled } = await setup();
    const route = router.routes[0].children![0];
    const mod = { loader: route.loader, handle: route.handle };
    const HydrateFallback = () => 'loading';
    hmr.routeModuleUpdated(['a'], { ...mod, HydrateFallback }, true, reload);
    expect(route.HydrateFallback).toBe(HydrateFallback);
    hmr.routeModuleUpdated(['a'], mod, true, reload);
    expect(route.HydrateFallback).toBeUndefined();
    await settled();
    expect(calls).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
    router.dispose();
  });

  it('a changed loader on the screen runs again: new data, same URL, replaced entry', async () => {
    const { calls, router, hmr, reload, settled } = await setup();
    const { key } = router.state.location;
    hmr.routeModuleUpdated(
      ['a'],
      { loader: () => 'a2', handle: { title: () => 'A' } },
      true,
      reload
    );
    await settled();
    expect(router.state.loaderData.a).toBe('a2');
    expect(router.state.location).toMatchObject({
      pathname: '/a',
      search: '?q=1',
    });
    expect(router.state.location.key).not.toBe(key);
    expect(router.state.historyAction).toBe('REPLACE');
    expect(calls).toEqual([]);
    expect(reload).not.toHaveBeenCalled();
  });

  it('an edit that leaves loader and handle alone runs no loader', async () => {
    const { calls, router, hmr, reload, settled } = await setup();
    const route = router.routes[0].children![0];
    const next = loaderOf('a2', calls);
    hmr.routeModuleUpdated(
      ['a'],
      { loader: next, handle: { title: () => 'A' } },
      true,
      reload
    );
    await settled();
    expect(calls).toEqual([]);
    expect(router.state.loaderData.a).toBe('a1');
    // The new loader is in place for the next navigation.
    expect(route.loader).toBe(next);
  });

  it('a changed file the module imports runs the loader again, same source or not', async () => {
    const { calls, router, hmr, reload, settled } = await setup();
    hmr.routeModuleUpdated(
      ['a'],
      { loader: loaderOf('a2', calls), handle: { title: () => 'A' } },
      false,
      reload
    );
    await settled();
    expect(calls).toContain('a2');
    expect(router.state.loaderData.a).toBe('a2');
  });

  it('a changed handle redraws through the same navigation', async () => {
    const { calls, router, hmr, reload, settled } = await setup();
    hmr.routeModuleUpdated(
      ['a'],
      { loader: loaderOf('a2', calls), handle: { title: () => 'A, edited' } },
      true,
      reload
    );
    await settled();
    expect(router.routes[0].children![0].handle).toEqual({
      title: expect.any(Function),
    });
    expect(calls).toContain('a2');
  });

  it('a route not on the screen only gets the new module', async () => {
    const { calls, router, hmr, reload, settled } = await setup();
    const { key } = router.state.location;
    const next = loaderOf('b2', calls);
    hmr.routeModuleUpdated(['b'], { loader: next }, true, reload);
    await settled();
    expect(router.state.location.key).toBe(key);
    expect(router.routes[0].children![1].loader).toBe(next);
    expect(calls).toEqual([]);
  });

  it('reloads the page without a registered router, after dispose, or with a hash', async () => {
    const reload = vi.fn();
    loadHmr().routeModuleUpdated(['a'], { loader: () => 1 }, true, reload);
    expect(reload).toHaveBeenCalledTimes(1);

    const disposed = await setup();
    disposed.router.dispose();
    disposed.hmr.routeModuleUpdated(
      ['a'],
      { loader: () => 1 },
      true,
      disposed.reload
    );
    expect(disposed.reload).toHaveBeenCalledTimes(1);

    const hashed = await setup('/a#top');
    hashed.hmr.routeModuleUpdated(
      ['a'],
      { loader: () => 1 },
      true,
      hashed.reload
    );
    await hashed.settled();
    expect(hashed.reload).toHaveBeenCalledTimes(1);
    expect(hashed.router.state.location.hash).toBe('#top');
  });

  it('waits for a navigation in progress, and keeps the basename', async () => {
    const { calls, router, hmr, reload, settled } = await setup(
      '/app/a?q=1',
      '/app'
    );
    const going = router.navigate('/b');
    hmr.routeModuleUpdated(['a'], { loader: () => 'a2' }, true, reload);
    await going;
    await settled();
    // Not taken back to /a: the screen after the navigation runs again.
    expect(router.state.location.pathname).toBe('/app/b');
    expect(calls.filter(c => c === 'b1')).toHaveLength(2);
    expect(reload).not.toHaveBeenCalled();
  });

  it('the plugin wires it up on the dev server, in the browser only', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lithent-router-hmr-'));
    const write = (file: string, text: string) => {
      mkdirSync(join(dir, file, '..'), { recursive: true });
      writeFileSync(join(dir, file), text);
    };
    write('src/root.tsx', 'export default () => null;\n');
    write('src/routes/a.tsx', 'export default () => null;\n');
    // Installed, so Vite's own resolver finds it: the plugin must come first.
    write(
      'node_modules/@lithent/router/package.json',
      '{ "name": "@lithent/router", "type": "module", "main": "index.js" }'
    );
    write(
      'node_modules/@lithent/router/index.js',
      'export const createBrowserRouter = () => ({});\n'
    );
    write(
      'src/routes.ts',
      "import { route } from '@lithent/router/routes';\nexport default [route('a', 'routes/a.tsx'), route('again', 'routes/a.tsx', { id: 'again' })];\n"
    );
    const vitest = process.env.VITEST;
    delete process.env.VITEST;
    const server = await createServer({
      root: dir,
      configFile: false,
      logLevel: 'silent',
      resolve: {
        alias: { '@lithent/router/routes': resolve(__dirname, '../routes.ts') },
      },
      plugins: [lithentRouter()],
      server: { middlewareMode: true },
      appType: 'custom',
    });
    process.env.VITEST = vitest;
    try {
      await server.pluginContainer.buildStart({});
      const plugin = server.config.plugins.find(
        p => p.name === 'lithent-router'
      )!;
      const api = (
        plugin.api as {
          lithentHmr: {
            module(id: string, code: string, ssr: boolean): any;
          };
        }
      ).lithentHmr;
      const file = normalizePath(join(dir, 'src/routes/a.tsx'));
      const extra = api.module(file, 'source', false);
      expect(extra.ignoredExports).toEqual([
        'loader',
        'clientLoader',
        'HydrateFallback',
        'hasServerLoader',
        '__lithentServerLoaderHash',
        'action',
        'clientAction',
        'hasServerAction',
        'headers',
        'middleware',
        'clientMiddleware',
        'shouldRevalidate',
        'validateSearch',
        'staleTime',
        'handle',
        'meta',
        'links',
      ]);
      expect(extra.code).toContain('["routes/a","again"]');
      expect(extra.code).toContain("from 'virtual:lithent-router/hmr'");
      // The hash follows the source.
      expect(api.module(file, 'source', false).code).toBe(extra.code);
      expect(api.module(file, 'edited', false).code).not.toBe(extra.code);
      expect(api.module(file, 'source', true)).toBeUndefined();
      expect(
        api.module(normalizePath(join(dir, 'src/other.tsx')), 'x', false)
      ).toBeUndefined();

      const container = server.pluginContainer;
      const importer = join(dir, 'src/entry.ts');
      expect((await container.resolveId('@lithent/router', importer))?.id).toBe(
        '\0lithent-router:dev-entry'
      );
      expect(
        await container.resolveId(
          '@lithent/router',
          '\0lithent-router:dev-entry'
        )
      ).not.toEqual(
        expect.objectContaining({ id: '\0lithent-router:dev-entry' })
      );
      expect(
        (await container.resolveId('@lithent/router', importer, { ssr: true }))
          ?.id
      ).not.toBe('\0lithent-router:dev-entry');
      const entry = (await container.load('\0lithent-router:dev-entry')) as
        | string
        | { code: string };
      expect(typeof entry === 'string' ? entry : entry.code).toContain(
        "export * from '@lithent/router'"
      );
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('names the file of each route, and gives server errors the lines of the files (ax-dx DC-3)', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'lithent-router-names-'));
    const write = (file: string, text: string) => {
      mkdirSync(join(dir, file, '..'), { recursive: true });
      writeFileSync(join(dir, file), text);
    };
    write('src/root.tsx', 'export default () => null;\n');
    write(
      'src/routes/a.tsx',
      `type Task = {
  id: string;
  title: string;
  status: string;
  tags: string[];
  notes: string[];
};

export const loader = () => {
  const task = undefined as unknown as Task;
  return task.id;
};
`
    );
    write(
      'src/routes.ts',
      "import { route } from '@lithent/router/routes';\nexport default [route('a', 'routes/a.tsx')];\n"
    );
    // Vitest turns this on for itself; a dev server runs without it.
    const { sourceMapsEnabled } = process;
    process.setSourceMapsEnabled(false);
    vi.stubEnv('VITEST', undefined);
    const server = await createServer({
      root: dir,
      configFile: false,
      logLevel: 'silent',
      resolve: {
        alias: { '@lithent/router/routes': resolve(__dirname, '../routes.ts') },
      },
      plugins: [lithentRouter()],
      server: { middlewareMode: true, ws: false },
      appType: 'custom',
    });
    vi.unstubAllEnvs();
    try {
      const { default: routes } = await server.ssrLoadModule(
        'virtual:lithent-router/routes'
      );
      expect(routes[0].file).toBe('src/root.tsx');
      expect(routes[0].children[0].file).toBe('src/routes/a.tsx');
      const { loader } = await routes[0].children[0].lazy();
      let error: Error | undefined;
      try {
        loader();
      } catch (thrown) {
        error = thrown as Error;
      }
      expect(error!.stack).not.toContain('src/routes/a.tsx:11:');
      // Node writes the lines of the files itself with source maps on.
      const { stack } = error!;
      process.setSourceMapsEnabled(true);
      (globalThis as any).__lithentRouterFixStack(error);
      expect(error!.stack).toBe(stack);
      process.setSourceMapsEnabled(false);
      (globalThis as any).__lithentRouterFixStack(error);
      expect(error!.stack).toContain('src/routes/a.tsx:11:');
    } finally {
      await server.close();
      rmSync(dir, { recursive: true, force: true });
      delete (globalThis as any).__lithentRouterFixStack;
      process.setSourceMapsEnabled(sourceMapsEnabled);
    }
  }, 60_000);

  it('does nothing of it in a build or under Vitest', () => {
    const plugin = lithentRouter();
    (plugin.configResolved as (config: unknown) => void)({
      command: 'serve',
      root: '/x',
    });
    const api = (plugin.api as { lithentHmr: { module: Function } }).lithentHmr;
    // process.env.VITEST is set here.
    expect(api.module('/x/src/routes/a.tsx', 'x', false)).toBeUndefined();
  });

  it('revalidates on meta/links/__lithentServerLoaderHash changes, invalidates off-screen caches, and handles revalidateRoutes HDR', async () => {
    const hmr = loadHmr();
    const reload = vi.fn();
    let aRuns = 0;
    let bRuns = 0;
    const loaderA = () => `a-${++aRuns}`;
    const loaderB = () => `b-${++bRuns}`;
    const meta1 = () => [{ title: 'T1' }];
    const meta2 = () => [{ title: 'T2' }];
    const links1 = () => [{ rel: 'stylesheet', href: '/1.css' }];
    const links2 = () => [{ rel: 'stylesheet', href: '/2.css' }];

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          children: [
            {
              id: 'a',
              path: 'a',
              staleTime: 60_000,
              loader: loaderA,
              meta: meta1,
              links: links1,
            },
            {
              id: 'b',
              path: 'b',
              staleTime: 60_000,
              loader: loaderB,
            },
          ],
        },
      ],
      { initialEntries: ['/a'] }
    );
    await router.ready();
    hmr.register(router);

    // Warm /b cache then return to /a (so /b is off-screen and cached)
    await router.navigate('/b');
    expect(bRuns).toBe(1);
    await router.navigate('/a');
    expect(aRuns).toBe(1);

    const flush = async () => {
      for (let i = 0; i < 6; i++) {
        await Promise.resolve();
        await new Promise(r => setTimeout(r, 0));
      }
    };

    // 1. Updating `meta` and `links` on active route triggers revalidation and updates route fields
    hmr.routeModuleUpdated(
      ['a'],
      { loader: loaderA, meta: meta2, links: links2, staleTime: 60_000 },
      true,
      reload
    );
    await flush();
    expect(router.routes[0].children![0].meta).toBe(meta2);
    expect(router.routes[0].children![0].links).toBe(links2);
    expect(aRuns).toBe(2);

    // 2. Updating off-screen route /b clears its staleTime cache even though /b is not matched
    const loaderB2 = () => `b2-${++bRuns}`;
    hmr.routeModuleUpdated(
      ['b'],
      { loader: loaderB2, staleTime: 60_000 },
      true,
      reload
    );
    await flush();
    expect(bRuns).toBe(1); // off-screen: not immediately run
    await router.navigate('/b');
    expect(bRuns).toBe(2); // cache was invalidated on HMR!
    expect(router.state.loaderData.b).toBe('b2-2');

    // 3. __lithentServerLoaderHash change triggers revalidation; identical hash skips
    await router.navigate('/a');
    const runsBeforeHash = aRuns;
    hmr.routeModuleUpdated(
      ['a'],
      {
        loader: loaderA,
        meta: meta2,
        links: links2,
        staleTime: 60_000,
        __lithentServerLoaderHash: 'hash-v1',
      },
      true,
      reload
    );
    await flush();
    expect(aRuns).toBe(runsBeforeHash + 1);

    hmr.routeModuleUpdated(
      ['a'],
      {
        loader: loaderA,
        meta: meta2,
        links: links2,
        staleTime: 60_000,
        __lithentServerLoaderHash: 'hash-v1',
      },
      true,
      reload
    );
    await flush();
    expect(aRuns).toBe(runsBeforeHash + 1);

    // 4. revalidateRoutes (server-only dependency HDR) revalidates matched route and clears off-screen cache
    hmr.revalidateRoutes(['a', 'b'], reload);
    await flush();
    expect(aRuns).toBe(runsBeforeHash + 2);
    await router.navigate('/b');
    expect(bRuns).toBe(3);
    expect(reload).not.toHaveBeenCalled();

    // 5. W-1: HMR revalidation bypasses shouldRevalidate(() => false) and does not invoke blocker guard
    await router.navigate('/a');
    const runsBeforeBlocked = aRuns;
    const guardSpy = vi.fn(() => true);
    const { routerInternals } = await import('../router');
    routerInternals.get(router)!.g = guardSpy;
    hmr.routeModuleUpdated(
      ['a'],
      {
        loader: () => {
          aRuns += 1;
          return `a-hmr-${aRuns}`;
        },
        shouldRevalidate: () => false,
        staleTime: 60_000,
      },
      true,
      reload
    );
    await flush();
    expect(aRuns).toBe(runsBeforeBlocked + 1);
    expect(guardSpy).not.toHaveBeenCalled();

    router.dispose();
  });
});
