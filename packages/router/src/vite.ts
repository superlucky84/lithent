import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { normalizePath, runnerImport } from 'vite';
import type { Plugin, ResolvedConfig, UserConfig, ViteDevServer } from 'vite';
import type { RouteConfig, RouteConfigEntry } from './routes';

// `@lithent/router/vite` (docs/router DESIGN §10.2): runs `routes.ts` in Node,
// serves the routes as a virtual module that server and browser share, writes
// a manifest of each route's chunk and CSS for the server, and reloads the
// page when the routes change.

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
  let routeFiles = new Map<string, string>(); // absolute file → route id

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
      routeFiles.set(normalizePath(absolute), id);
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
    },
    async buildStart() {
      await loadRoutes();
      dependencies.forEach(file => this.addWatchFile(file));
    },
    resolveId: id => (id === ROUTES_MODULE ? RESOLVED : undefined),
    load: id => (id === RESOLVED ? code : undefined),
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
        const id = routeFiles.get(normalizePath(output.facadeModuleId));
        if (!id) continue;
        const files = new Set<string>();
        const css = new Set<string>();
        collect(output.fileName, files, css);
        files.delete(output.fileName);
        manifest[id] = {
          file: output.fileName,
          imports: [...files],
          css: [...css],
        };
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
