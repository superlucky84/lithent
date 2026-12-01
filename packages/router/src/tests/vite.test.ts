// @vitest-environment node
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
  mkdirSync,
  existsSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { build, createServer } from 'vite';
import { index, layout, prefix, route } from '../routes';
import lithentRouter, { MANIFEST_FILE, ROUTES_MODULE } from '../vite';
import type { RouteManifest } from '../vite';
import { createStaticHandler, routeAssets } from '../server';
import type { StaticHandlerContext } from '../server';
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

  it('makes Vite SSR and Vitest load the router through the app, so it follows the lithent alias', () => {
    const config = (lithentRouter().config as () => Record<string, any>)();
    expect(config.ssr.noExternal).toContain('@lithent/router');
    expect(config.test.server.deps.inline).toContain('@lithent/router');
  });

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
