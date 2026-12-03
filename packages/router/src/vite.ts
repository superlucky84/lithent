import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { normalizePath, runnerImport } from 'vite';
import type { Plugin, ResolvedConfig, UserConfig, ViteDevServer } from 'vite';
import type { RouteConfig, RouteConfigEntry } from './routes';

// `@lithent/router/vite` (docs/router DESIGN §10.2): runs `routes.ts` in Node,
// serves the routes as a virtual module that server and browser share, writes
// a manifest of each route's chunk and CSS for the server, and reloads the
// page when the routes change. In development, an edit of a route module
// keeps the screen: lithent-vite updates its components and this plugin its
// `loader` and `handle`, running the screen's loaders again when their data
// may have changed (React Router's HMR and HDR, DC-25).

export type LithentRouterOptions = {
  /** Where `root.tsx`, `routes.ts` and the route files live (DC-12). */
  appDirectory?: string;
};

/** Route id → the client chunk of its module, the chunks it imports and its CSS. */
export type RouteManifest = Record<
  string,
  { file: string; imports: string[]; css: string[] }
>;

export const ROUTES_MODULE = 'virtual:lithent-router/routes';
export const MANIFEST_FILE = 'lithent-router-manifest.json';
const RESOLVED = `\0${ROUTES_MODULE}`;
const HMR_MODULE = 'virtual:lithent-router/hmr';
const HMR_RESOLVED = `\0${HMR_MODULE}`;
/** `@lithent/router` as the app imports it in development, in the browser. */
const DEV_ENTRY = '\0lithent-router:dev-entry';
/** Route module exports this plugin updates itself (DC-25). */
const ROUTE_EXPORTS = ['loader', 'handle'];

/**
 * `@lithent/router` in development, in the browser: the same exports, and a
 * `createBrowserRouter` that registers its router for route module updates.
 * Nothing of it reaches the router's bundle.
 */
const DEV_ENTRY_CODE = `export * from '@lithent/router';
import { createBrowserRouter as create } from '@lithent/router';
import { register } from '${HMR_MODULE}';
export const createBrowserRouter = (routes, options) => register(create(routes, options));
`;

/**
 * Applies a route module's update to the registered routers (DC-25). A new
 * `loader` or `handle` goes into the route; when the loader changed, or a
 * file the module imports did (the loader may use it), or the handle
 * changed, the screen showing the route runs its loaders again: the same URL,
 * replacing the entry (React Router's same-URL navigation), scroll kept.
 * Without a registered router (a router made another way), the page reloads.
 */
const HMR_CODE = `const routers = new Set();
export const register = router => {
  routers.add(router);
  const dispose = router.dispose;
  router.dispose = () => {
    routers.delete(router);
    dispose();
  };
  return router;
};
// The same value, functions with the same source, or objects of those.
const same = (a, b, depth = 0) =>
  Object.is(a, b) ||
  (typeof a === 'function' && typeof b === 'function' && String(a) === String(b)) ||
  (depth < 8 && !!a && !!b && typeof a === 'object' && typeof b === 'object' &&
    Object.keys(a).length === Object.keys(b).length &&
    Object.keys(a).every(key => same(a[key], b[key], depth + 1)));
const find = (routes, id) => {
  for (const route of routes) {
    if (route.id === id) return route;
    const child = route.children && find(route.children, id);
    if (child) return child;
  }
};
const pending = new Map();
const revalidate = () => {
  for (const [router, reload] of pending) {
    const run = () => {
      const { pathname, search, hash, state } = router.state.location;
      // The same URL with a hash only scrolls to it.
      if (hash) return reload();
      const base = router.basename === '/' ? '' : router.basename;
      router.navigate(
        { pathname: pathname.slice(base.length) || '/', search },
        { replace: true, preventScrollReset: true, state }
      );
    };
    if (router.state.navigation.state === 'idle') run();
    else {
      const stop = router.subscribe(next => {
        if (next.navigation.state === 'idle') {
          stop();
          run();
        }
      });
    }
  }
  pending.clear();
};
/** \`ownSource\`: the module's own file changed; otherwise a file it imports. */
export const routeModuleUpdated = (ids, mod, ownSource, reload) => {
  if (!routers.size) return reload();
  for (const router of routers) {
    for (const id of ids) {
      const route = find(router.routes, id);
      // Not loaded yet: its lazy() brings the new module.
      if (!route || route.lazy) continue;
      const rerun =
        (ownSource ? !same(route.loader, mod.loader) : !!(route.loader || mod.loader)) ||
        !same(route.handle, mod.handle);
      route.loader = mod.loader;
      route.handle = mod.handle;
      // lithent-vite keeps the components' identity; this only matters
      // for one it does not wrap, which reloads the page anyway.
      route.Component = mod.default;
      route.ErrorBoundary = mod.ErrorBoundary;
      route.HydrateFallback = mod.HydrateFallback;
      route.Layout = mod.Layout;
      if (rerun && router.state.matches.some(m => m.route.id === id)) {
        if (!pending.size) queueMicrotask(revalidate);
        pending.set(router, reload);
      }
    }
  }
};
`;

/**
 * Appended to a route module with components by lithent-vite (through
 * `api.lithentHmr`). The source hash tells an edit of this file from an edit
 * of a file it imports: the new module stores its hash before the old
 * module's accept callback runs.
 */
const routeHmrCode = (
  ids: string[],
  hash: string
) => `import { routeModuleUpdated as __lithentRouteModuleUpdated } from '${HMR_MODULE}';
if (import.meta.hot) {
  const __lithentRouteSource = '${hash}';
  import.meta.hot.data.lithentRouteSource = __lithentRouteSource;
  import.meta.hot.accept(mod => {
    if (mod) __lithentRouteModuleUpdated(${JSON.stringify(ids)}, mod,
      import.meta.hot.data.lithentRouteSource !== __lithentRouteSource,
      () => import.meta.hot.invalidate('route module update without a router'));
  });
}`;
const EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js'];

const routeId = (file: string) => file.replace(/\.[^/.]+$/, '');

const findFile = (base: string) =>
  EXTENSIONS.map(ext => base + ext).find(path => existsSync(path));

const lithentRouter = ({
  appDirectory = 'src',
}: LithentRouterOptions = {}): Plugin => {
  let config: ResolvedConfig;
  let appDir = '';
  let entries: RouteConfigEntry[] = [];
  let code = '';
  let dependencies: string[] = []; // routes.ts and what it imports
  let routeFiles = new Map<string, string[]>(); // absolute file → route ids
  /** The dev server in the browser: where route module updates apply. */
  let dev = false;

  const routesFile = () => findFile(resolve(appDir, 'routes'));
  const rootFile = () => findFile(resolve(appDir, 'root'));

  const loadRoutes = async () => {
    const file = routesFile();
    if (!file) throw new Error(`@lithent/router: no routes file in ${appDir}.`);
    // flatRoutes() reads the app directory from here, as React Router's
    // reads it from its plugin (src/fs-routes.ts).
    (globalThis as Record<string, unknown>).__lithentRouterAppDirectory =
      appDir;
    const result = await runnerImport<{ default: RouteConfig }>(file, {
      root: config.root,
      configFile: false,
      logLevel: 'error',
      resolve: { alias: config.resolve.alias },
    });
    entries = await result.module.default;
    dependencies = [file, ...result.dependencies].map(dependency =>
      normalizePath(resolve(config.root, dependency))
    );
    routeFiles = new Map();
    code = toCode();
  };

  /** The route objects as code: every module behind `lazy: () => import()`. */
  const toCode = () => {
    const root = rootFile();
    if (!root) throw new Error(`@lithent/router: no root file in ${appDir}.`);
    const lazyOf = (absolute: string, id: string) => {
      const file = normalizePath(absolute);
      routeFiles.set(file, [...(routeFiles.get(file) || []), id]);
      return `lazy: () => import(${JSON.stringify(normalizePath(absolute))})`;
    };
    const write = (list: RouteConfigEntry[]): string =>
      `[${list
        .map(entry => {
          const id = entry.id || routeId(normalizePath(entry.file));
          const fields = [
            `id: ${JSON.stringify(id)}`,
            entry.path != null && `path: ${JSON.stringify(entry.path)}`,
            entry.index && 'index: true',
            entry.caseSensitive && 'caseSensitive: true',
            lazyOf(resolve(appDir, entry.file), id),
            entry.children && `children: ${write(entry.children)}`,
          ].filter(Boolean);
          return `{ ${fields.join(', ')} }`;
        })
        .join(', ')}]`;
    const children = write(entries);
    return `export default [{ id: "root", path: "", ${lazyOf(root, 'root')}, children: ${children} }];\n`;
  };

  /** The routes file, the root file and every file `routes.ts` names. */
  const isRouteFile = (file: string) => {
    const path = normalizePath(file);
    const named = (list: RouteConfigEntry[]): boolean =>
      list.some(
        entry =>
          normalizePath(resolve(appDir, entry.file)) === path ||
          (!!entry.children && named(entry.children))
      );
    return (
      path === normalizePath(routesFile() || '') ||
      path === normalizePath(rootFile() || resolve(appDir, 'root.tsx')) ||
      named(entries)
    );
  };

  /**
   * Runs `routes.ts` again and reloads the page when the routes changed, or
   * `always`. Runs one at a time, in order. An error (a half-edited
   * `routes.ts`) is shown and the server keeps running.
   */
  let queue = Promise.resolve();
  const reload = (server: ViteDevServer, always: boolean) =>
    (queue = queue.then(async () => {
      const before = code;
      try {
        await loadRoutes();
      } catch (error) {
        const { message, stack = '' } = error as Error;
        server.config.logger.error(`[lithent-router] ${message}`, {
          error: error as Error,
        });
        server.ws.send({ type: 'error', err: { message, stack } });
        return;
      }
      if (!always && code === before) return;
      const module = server.moduleGraph.getModuleById(RESOLVED);
      if (module) server.moduleGraph.invalidateModule(module);
      server.ws.send({ type: 'full-reload' });
    }));

  return {
    name: 'lithent-router',
    // The router follows the app's `lithent` alias in Vite SSR and in Vitest
    // too: as an external dependency it would load the base core (DESIGN §8).
    config: () =>
      ({
        ssr: { noExternal: ['@lithent/router'] },
        test: { server: { deps: { inline: ['@lithent/router'] } } },
      }) as UserConfig,
    configResolved(resolved) {
      config = resolved;
      appDir = resolve(config.root, appDirectory);
      dev = config.command === 'serve' && !process.env.VITEST;
    },
    api: {
      // lithent-vite (LithentHmrApi): route modules leave their loader and
      // handle to this plugin.
      lithentHmr: {
        module(id: string, code: string, ssr: boolean) {
          const ids = dev && !ssr ? routeFiles.get(normalizePath(id)) : null;
          if (!ids) return undefined;
          const hash = createHash('sha1').update(code).digest('hex');
          return {
            ignoredExports: ROUTE_EXPORTS,
            code: routeHmrCode(ids, hash.slice(0, 16)),
          };
        },
      },
    },
    async buildStart() {
      await loadRoutes();
      dependencies.forEach(file => this.addWatchFile(file));
    },
    resolveId: {
      // Ahead of Vite's resolver, which would take `@lithent/router` first.
      order: 'pre',
      handler(id, importer, options) {
        if (id === ROUTES_MODULE) return RESOLVED;
        if (id === HMR_MODULE) return HMR_RESOLVED;
        // The app's own imports, in the browser; not the dependency scan.
        const scan = (options as { scan?: boolean }).scan;
        if (id === '@lithent/router' && dev && !options.ssr && !scan) {
          return importer === DEV_ENTRY ? undefined : DEV_ENTRY;
        }
        return undefined;
      },
    },
    load(id) {
      if (id === RESOLVED) return code;
      if (id === HMR_RESOLVED) return HMR_CODE;
      if (id === DEV_ENTRY) return DEV_ENTRY_CODE;
      return undefined;
    },
    configureServer(server) {
      // `routes.ts` (or a file it imports) edited, or a route file added or
      // removed: a full reload. A file added or removed elsewhere in the app
      // directory reloads when the routes change (`flatRoutes()` picks it
      // up). Edits inside a route file are left to HMR.
      server.watcher.on('change', file => {
        if (dependencies.includes(normalizePath(file))) reload(server, true);
      });
      const onAddOrRemove = (file: string) => {
        if (isRouteFile(file)) reload(server, true);
        else if (normalizePath(file).startsWith(normalizePath(appDir) + '/')) {
          reload(server, false);
        }
      };
      server.watcher.on('add', onAddOrRemove);
      server.watcher.on('unlink', onAddOrRemove);
    },
    generateBundle(_options, bundle) {
      if (config.build.ssr) return;
      type Chunk = {
        imports: string[];
        viteMetadata?: { importedCss: Set<string> };
      };
      // Everything a route chunk loads with it: the chunks it imports
      // statically, transitively, and the CSS of all of them.
      const collect = (
        fileName: string,
        files: Set<string>,
        css: Set<string>
      ) => {
        const chunk = bundle[fileName] as unknown as Chunk | undefined;
        if (!chunk || files.has(fileName)) return;
        files.add(fileName);
        if (chunk.viteMetadata)
          chunk.viteMetadata.importedCss.forEach(f => css.add(f));
        chunk.imports.forEach(f => collect(f, files, css));
      };
      const manifest: RouteManifest = {};
      for (const output of Object.values(bundle)) {
        if (output.type !== 'chunk' || !output.facadeModuleId) continue;
        const ids = routeFiles.get(normalizePath(output.facadeModuleId));
        if (!ids) continue;
        const files = new Set<string>();
        const css = new Set<string>();
        collect(output.fileName, files, css);
        files.delete(output.fileName);
        // A file two routes use: one chunk, an entry for each route.
        for (const id of ids) {
          manifest[id] = {
            file: output.fileName,
            imports: [...files],
            css: [...css],
          };
        }
      }
      this.emitFile({
        type: 'asset',
        fileName: MANIFEST_FILE,
        source: JSON.stringify(manifest, null, 2),
      });
    },
  };
};

export default lithentRouter;
