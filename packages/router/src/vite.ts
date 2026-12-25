import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { createServer, normalizePath, runnerImport } from 'vite';
import type { Plugin, ResolvedConfig, UserConfig, ViteDevServer } from 'vite';
import type { RouteObject } from './router';
import type { RouteConfig, RouteConfigEntry } from './routes';
import { joinPaths, normalizePathname } from './path';
import { collectStaticPaths, prerenderRoutes } from './prerender';
import type {
  PrerenderConfig,
  PrerenderOptions,
  PrerenderRenderArgs,
  PrerenderResult,
  PrerenderRoutesOptions,
} from './prerender';
import {
  externalizedMessage,
  isServerOnly,
  parseExternalized,
  serverOnlyMessage,
} from './server-only';
import type { AppInfo } from './server-only';
import { stripServerLoader } from './split-route';
import {
  DEFAULT_TYPEGEN_DIR,
  generateRouteTypes,
  runTypegen,
  runTypegenCli,
} from './typegen';
import type {
  GenerateRouteTypesOptions,
  GenerateRouteTypesResult,
  RunTypegenOptions,
  TypegenOptions,
} from './typegen';

export {
  DEFAULT_TYPEGEN_DIR,
  generateRouteTypes,
  runTypegen,
  runTypegenCli,
  collectStaticPaths,
  prerenderRoutes,
};
export type {
  GenerateRouteTypesOptions,
  GenerateRouteTypesResult,
  RunTypegenOptions,
  TypegenOptions,
  PrerenderConfig,
  PrerenderOptions,
  PrerenderRenderArgs,
  PrerenderResult,
  PrerenderRoutesOptions,
};

// `@lithent/router/vite` (docs/router DESIGN §10.2, §18.3, §18.9, §18.11):
// runs `routes.ts` in Node, serves the routes as a virtual module that server
// and browser share, writes a manifest of each route's chunk and CSS for the
// server, reloads the page when the routes change, optionally splits
// server-only `loader`/`action`/`middleware`/`headers` exports out of client route
// modules (`serverLoaders: true`, DC-31, DC-35, DC-39), generates per-route
// `+types` definitions (`typegen`, DC-37), and optionally prerenders static
// HTML/data files during production builds (`prerender`, DC-39). In
// development, an edit of a route module keeps the screen (DC-25).

export type LithentRouterOptions = {
  /** Where `root.tsx`, `routes.ts` and the route files live (DC-12). */
  appDirectory?: string;
  /**
   * Opt-in (DC-31, #151): strip `loader`/`action`/`middleware`/`headers` and their
   * server-only imports from client route modules so they run only on the
   * server and client navigations fetch `?_data=`. Defaults to `false`.
   */
  serverLoaders?: boolean;
  /**
   * Generate per-route `+types/<file>.d.ts` files on dev start, route config
   * changes, and build (DC-37, #161). Defaults to `true` (`.lithent-router/types`);
   * pass `false` to disable or `{ outDir }` to customize the output directory.
   */
  typegen?: boolean | TypegenOptions;
  /**
   * Opt-in static prerendering (SSG) during production client builds
   * (DC-39, #163). Pass `true` to auto-prerender static routes, an array or
   * async function returning paths, or a `PrerenderOptions` object.
   */
  prerender?: PrerenderConfig | PrerenderOptions;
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
const REVALIDATE_EVENT = 'lithent-router:revalidate';
/** `@lithent/router` as the app imports it in development, in the browser. */
const DEV_ENTRY = '\0lithent-router:dev-entry';
/** Route module exports this plugin updates itself (DC-25, DC-30, DC-31, DC-32). */
const ROUTE_EXPORTS = [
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
];

/**
 * `@lithent/router` in development, in the browser: the same exports, and a
 * `createBrowserRouter` that registers its router for route module updates.
 * Nothing of it reaches the router's bundle.
 */
const DEV_ENTRY_CODE = `export * from '@lithent/router';
import { createBrowserRouter as create } from '@lithent/router';
import { register, revalidateRoutes } from '${HMR_MODULE}';
export const createBrowserRouter = (routes, options) => register(create(routes, options));
if (import.meta.hot) {
  import.meta.hot.on('${REVALIDATE_EVENT}', ({ ids }) => {
    if (Array.isArray(ids)) revalidateRoutes(ids, () => window.location.reload());
  });
}
`;

/**
 * Applies a route module's update to the registered routers (DC-25). A new
 * `loader`, `clientLoader`, `action`, `clientAction`, `shouldRevalidate`,
 * `validateSearch`, `staleTime`, `handle`, `meta` or `links` goes into the
 * route; when any loader-affecting export changed, or a file the module
 * imports did (the loader may use it), the screen showing the route runs its
 * loaders again: the same URL, replacing the entry (React Router's same-URL
 * navigation), scroll kept. Without a registered router (a router made another
 * way), the page reloads.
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
      if (router.invalidate) {
        router.invalidate();
        return;
      }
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
export const revalidateRoutes = (ids, reload) => {
  for (const router of routers) {
    if (router.invalidate) {
      for (const id of ids) router.invalidate(id, { revalidate: false });
    }
    if (ids.some(id => router.state.matches.some(m => m.route.id === id))) {
      if (!pending.size) queueMicrotask(revalidate);
      pending.set(router, reload);
    }
  }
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
        (ownSource
          ? !same(route.loader, mod.loader) ||
            !same(route.clientLoader, mod.clientLoader) ||
            !same(route.hasServerLoader, mod.hasServerLoader) ||
            !same(route.__lithentServerLoaderHash, mod.__lithentServerLoaderHash)
          : !!(route.loader || mod.loader || route.clientLoader || mod.clientLoader || route.hasServerLoader || mod.hasServerLoader)) ||
        !same(route.clientMiddleware, mod.clientMiddleware) ||
        !same(route.validateSearch, mod.validateSearch) ||
        !same(route.staleTime, mod.staleTime) ||
        !same(route.handle, mod.handle) ||
        !same(route.meta, mod.meta) ||
        !same(route.links, mod.links);
      route.loader = mod.loader;
      route.clientLoader = mod.clientLoader;
      route.hasServerLoader = mod.hasServerLoader;
      route.__lithentServerLoaderHash = mod.__lithentServerLoaderHash;
      route.action = mod.action;
      route.clientAction = mod.clientAction;
      route.hasServerAction = mod.hasServerAction;
      route.headers = mod.headers;
      route.middleware = mod.middleware;
      route.clientMiddleware = mod.clientMiddleware;
      route.shouldRevalidate = mod.shouldRevalidate;
      route.validateSearch = mod.validateSearch;
      route.staleTime = mod.staleTime;
      route.handle = mod.handle;
      route.meta = mod.meta;
      route.links = mod.links;
      // lithent-vite keeps the components' identity; this only matters
      // for one it does not wrap, which reloads the page anyway.
      route.Component = mod.default;
      route.ErrorBoundary = mod.ErrorBoundary;
      route.HydrateFallback = mod.HydrateFallback;
      route.Layout = mod.Layout;
      if (rerun) {
        if (router.invalidate) router.invalidate(id, { revalidate: false });
        if (router.state.matches.some(m => m.route.id === id)) {
          if (!pending.size) queueMicrotask(revalidate);
          pending.set(router, reload);
        }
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
  serverLoaders = false,
  typegen = true,
  prerender,
}: LithentRouterOptions = {}): Plugin => {
  let config: ResolvedConfig;
  let appDir = '';
  let typegenOutDir: string | null = null;
  let entries: RouteConfigEntry[] = [];
  let code = '';
  let dependencies: string[] = []; // routes.ts and what it imports
  let routeFiles = new Map<string, string[]>(); // absolute file → route ids
  let routeUrls = new Map<string, string[]>(); // absolute file → URL patterns
  /** Vite's reports about Node modules, until the build knows every import. */
  let externalized: { module: string; importer: string }[] = [];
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
    routeUrls = new Map();
    code = toCode();
    if (typegenOutDir) {
      generateRouteTypes({
        root: config.root,
        appDir,
        rootFile: rootFile()!,
        entries,
        outDir: typegenOutDir,
      });
    }
  };

  /** The route objects as code: every module behind `lazy: () => import()`. */
  const toCode = () => {
    const root = rootFile();
    if (!root) throw new Error(`@lithent/router: no root file in ${appDir}.`);
    const lazyOf = (absolute: string, id: string, url?: string) => {
      const file = normalizePath(absolute);
      routeFiles.set(file, [...(routeFiles.get(file) || []), id]);
      const urls = routeUrls.get(file) || [];
      routeUrls.set(file, url ? [...urls, url] : urls);
      return `lazy: () => import(${JSON.stringify(normalizePath(absolute))})`;
    };
    const write = (list: RouteConfigEntry[], parent = '/'): string =>
      `[${list
        .map(entry => {
          const url = normalizePathname(joinPaths([parent, entry.path || '']));
          const id = entry.id || routeId(normalizePath(entry.file));
          const fields = [
            `id: ${JSON.stringify(id)}`,
            entry.path != null && `path: ${JSON.stringify(entry.path)}`,
            entry.index && 'index: true',
            entry.caseSensitive && 'caseSensitive: true',
            lazyOf(
              resolve(appDir, entry.file),
              id,
              entry.index || entry.path ? url : undefined
            ),
            entry.children && `children: ${write(entry.children, url)}`,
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

  const app = (): AppInfo => ({
    root: config.root,
    serverLoaders,
    routeOf: file => routeUrls.get(file),
  });

  /**
   * The browser modules that import a server-only one. The routes module
   * imports every route file, whatever its name: `reports.server.tsx` is the
   * page `/reports/server`.
   */
  const browserImporters = (id: string, importers: Iterable<string>) =>
    isServerOnly(id, config.root)
      ? [...importers].filter(importer => importer !== RESOLVED)
      : [];

  return {
    name: 'lithent-router',
    // The router and `lithent/*` subpaths (`lithent/ssr`, `lithent/helper`,
    // `lithent/test`, …) follow the app's `lithent` alias in Vite SSR and
    // Vitest too: left external, installed subpaths resolve `'lithent'` to the
    // base core and split the runtime across two cores (DESIGN §8, #154).
    config: () =>
      ({
        ssr: { noExternal: ['@lithent/router', 'lithent'] },
        test: { server: { deps: { inline: ['@lithent/router', 'lithent'] } } },
      }) as UserConfig,
    configResolved(resolved) {
      config = resolved;
      appDir = resolve(config.root, appDirectory);
      typegenOutDir =
        typegen === false
          ? null
          : resolve(
              config.root,
              (typeof typegen === 'object' && typegen.outDir) ||
                DEFAULT_TYPEGEN_DIR
            );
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
    transform(source, id, options) {
      if (options?.ssr) return null;
      if (isServerOnly(id, config.root)) {
        if (dev && this.environment.mode === 'dev') {
          const { moduleGraph } = this.environment;
          const importersOf = (of: string) =>
            [...(moduleGraph.getModuleById(of)?.importers || [])].flatMap(
              ({ id }) => id || []
            );
          const importers = browserImporters(id, importersOf(id));
          if (importers.length) {
            this.error({
              message: serverOnlyMessage(id, importers, importersOf, app()),
              id: importers[0],
            });
          }
        }
        // A build stops in `buildEnd`, when it knows the way to the module.
        // Until then the module is empty, so what it imports cannot fail first.
        if (
          config.command === 'build' &&
          !routeFiles.has(normalizePath(id.split('?')[0])) &&
          !this.getModuleInfo(id)?.isEntry
        ) {
          return { code: 'export {};', map: null };
        }
      }
      if (!serverLoaders) return null;
      const cleanId = normalizePath(id.split('?')[0]);
      if (!routeFiles.has(cleanId)) return null;
      const result = stripServerLoader(
        source,
        codeToParse => this.parse(codeToParse),
        dev
          ? {
              hash: loaderSrc =>
                createHash('sha1').update(loaderSrc).digest('hex').slice(0, 16),
            }
          : {}
      );
      if (
        !result.hasLoader &&
        !result.hasAction &&
        !result.hasMiddleware &&
        !result.hasHeaders
      ) {
        return null;
      }
      return { code: result.code, map: null };
    },
    onLog(_level, log) {
      const found =
        log.plugin !== 'lithent-router' && parseExternalized(log.message);
      if (!found) return undefined;
      externalized.push(found); // reported in `buildEnd`, with the way to it
      return false;
    },
    buildEnd() {
      if (config.command !== 'build') return;
      if (this.environment.config.consumer === 'server') return;
      const importersOf = (id: string) => {
        const info = this.getModuleInfo(id);
        return info ? [...info.importers, ...info.dynamicImporters] : [];
      };
      for (const found of externalized) {
        this.warn(externalizedMessage(found, importersOf, app()));
      }
      externalized = [];
      const messages = [...this.getModuleIds()].flatMap(id => {
        const importers = browserImporters(id, importersOf(id));
        return importers.length
          ? serverOnlyMessage(id, importers, importersOf, app())
          : [];
      });
      if (messages.length) this.error(messages.join('\n\n'));
    },
    handleHotUpdate({ file, server }) {
      if (!serverLoaders || !dev) return;
      const changed = normalizePath(file);
      // If a server-only dependency of a route's loader changed, it isn't in
      // the client module graph: walk SSR importers and ask the browser to
      // revalidate any matched routes that depend on it.
      const ssrGraph =
        server.environments && server.environments.ssr
          ? server.environments.ssr.moduleGraph
          : server.moduleGraph;
      const mods = ssrGraph.getModulesByFile(changed);
      if (!mods || !mods.size) return;
      const affected = new Set<string>();
      const visited = new Set<unknown>();
      const walk = (mod: {
        file?: string | null;
        importers?: Set<unknown>;
      }) => {
        if (visited.has(mod)) return;
        visited.add(mod);
        if (mod.file) {
          const ids = routeFiles.get(normalizePath(mod.file));
          if (ids && normalizePath(mod.file) !== changed) {
            ids.forEach(id => affected.add(id));
          }
        }
        if (mod.importers) {
          mod.importers.forEach(imp =>
            walk(imp as { file?: string | null; importers?: Set<unknown> })
          );
        }
      };
      mods.forEach(mod =>
        walk(mod as { file?: string | null; importers?: Set<unknown> })
      );
      if (affected.size) {
        server.ws.send({
          type: 'custom',
          event: REVALIDATE_EVENT,
          data: { ids: [...affected] },
        });
      }
    },
    configureServer(server) {
      const inTypegenDir = (file: string) => {
        if (!typegenOutDir) return false;
        const norm = normalizePath(file);
        return (
          norm === normalizePath(join(typegenOutDir, '+register.d.ts')) ||
          (norm.startsWith(normalizePath(typegenOutDir) + '/') &&
            /(?:^|\/)\+types\/[^/]+\.d\.ts$/.test(norm))
        );
      };
      // `routes.ts` (or a file it imports) edited, or a route file added or
      // removed: a full reload. A file added or removed elsewhere in the app
      // directory reloads when the routes change (`flatRoutes()` picks it
      // up). Edits inside a route file are left to HMR.
      server.watcher.on('change', file => {
        if (inTypegenDir(file)) return;
        if (dependencies.includes(normalizePath(file))) reload(server, true);
      });
      const onAddOrRemove = (file: string) => {
        if (inTypegenDir(file)) return;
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
    async closeBundle() {
      if (!prerender || config.build.ssr || config.command !== 'build') return;
      const opts: PrerenderOptions =
        typeof prerender === 'object' && !Array.isArray(prerender)
          ? prerender
          : { paths: prerender };
      const rawPaths =
        opts.paths === true
          ? collectStaticPaths(entries)
          : typeof opts.paths === 'function'
            ? await opts.paths()
            : Array.isArray(opts.paths)
              ? opts.paths
              : [];
      if (!rawPaths.length) return;

      const outDir = resolve(config.root, config.build.outDir);
      const indexHtmlPath = join(outDir, 'index.html');
      const template = existsSync(indexHtmlPath)
        ? readFileSync(indexHtmlPath, 'utf8')
        : undefined;

      const virtualRoutesPlugin: Plugin = {
        name: 'lithent-router:prerender-routes',
        resolveId(id) {
          if (id === ROUTES_MODULE) return RESOLVED;
          return undefined;
        },
        load(id) {
          if (id === RESOLVED) return code;
          return undefined;
        },
      };
      const extraTransform: Record<string, unknown> = {};
      if ('oxc' in config && (config as Record<string, unknown>).oxc) {
        extraTransform.oxc = (config as Record<string, unknown>).oxc;
      }
      if ('esbuild' in config && (config as Record<string, unknown>).esbuild) {
        extraTransform.esbuild = (config as Record<string, unknown>).esbuild;
      }
      const server = await createServer({
        root: config.root,
        configFile: false,
        logLevel: 'error',
        appType: 'custom',
        server: { middlewareMode: true, ws: false },
        resolve: { alias: config.resolve.alias },
        ssr: { noExternal: ['@lithent/router', 'lithent'] },
        plugins: [virtualRoutesPlugin],
        ...extraTransform,
      });
      try {
        const [mod, serverMod, lithentMod, ssrMod] = await Promise.all([
          server.ssrLoadModule(ROUTES_MODULE),
          server.ssrLoadModule('@lithent/router/server'),
          server.ssrLoadModule('lithent'),
          server.ssrLoadModule('lithent/ssr'),
        ]);
        await prerenderRoutes({
          routes: (mod as { default: RouteObject[] }).default,
          outDir,
          paths: rawPaths,
          origin: opts.origin,
          basename: opts.basename,
          emitData: opts.emitData,
          template,
          render: opts.render,
          runtime: {
            h: lithentMod.h,
            renderToString: ssrMod.renderToString,
            createStaticHandler: serverMod.createStaticHandler,
            StaticRouterProvider: serverMod.StaticRouterProvider,
            serializeHydrationData: serverMod.serializeHydrationData,
          },
        });
      } finally {
        await server.close();
      }
    },
  };
};

export default lithentRouter;
