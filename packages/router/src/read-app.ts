// Reads the routes of an app: `routes.ts` runs, route objects are read from the
// code. `describeRoutes()` and `screenSize()` start from this (docs/ax-dx DC-4,
// DC-9, #188). Runs in Node only.

import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { normalizePath } from 'vite';
import type { ResolvedConfig } from 'vite';
import { loadRouteConfig, patternOf } from './route-config';
import { routeObjects } from './route-objects';
import type { RouteCode, RoutePart, RouterCode } from './route-objects';
import type { RouteConfigEntry } from './routes';
import { PLUGIN } from './server-only';
import { ROUTES_MODULE, createSource } from './source';

export type Route = RouteCode & { pattern: string; children?: Route[] };
type Listed = {
  /** `routes.ts` and what it imports, when the routes come from there. */
  listedIn: string[];
};
export type Router = Omit<RouterCode, 'routes'> & Listed & { routes: Route[] };

export const SCRIPT = /\.[cm]?[jt]sx?$/;
const TEST = /\.(?:test|spec)\.[cm]?[jt]sx?$/;
/** Not a part of the app: a type file, or a story with a router of its own. */
const ASIDE = /\.(?:d\.[cm]?ts|stories\.[cm]?[jt]sx?)$/;

export const isFile = (path: string) =>
  existsSync(path) && statSync(path).isFile();

/** Every script of the project, with the pages and the tests apart. */
const scan = (root: string, config: ResolvedConfig) => {
  const skip = new Set(
    [
      config.publicDir,
      ...['dist', 'build', 'coverage', config.build.outDir].map(dir =>
        resolve(root, dir)
      ),
      ...Object.values(config.environments).map(({ build }) =>
        resolve(root, build.outDir)
      ),
    ]
      .filter(Boolean)
      .map(normalizePath)
  );
  const sources: string[] = [];
  const pages: string[] = [];
  const tests: string[] = [];
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const path = normalizePath(join(dir, entry.name));
      if (entry.isDirectory()) {
        if (entry.name[0] === '.' || entry.name === 'node_modules') continue;
        if (!skip.has(path)) visit(path);
      } else if (entry.name.endsWith('.html')) pages.push(path);
      else if (TEST.test(entry.name)) tests.push(path);
      else if (SCRIPT.test(entry.name) && !ASIDE.test(entry.name)) {
        sources.push(path);
      }
    }
  };
  visit(root);
  return {
    sources: sources.sort(),
    pages: pages.sort(),
    tests: tests.sort(),
  };
};

const withPatterns = (routes: RouteCode[], parent = '/'): Route[] =>
  routes.map(route => {
    const pattern = patternOf(parent, route.path);
    return {
      ...route,
      pattern,
      children: route.children && withPatterns(route.children, pattern),
    };
  });

/** A route draws a screen of its own: it has a path or is an index route. */
export const isScreen = (route: Route) => route.index || route.path != null;

/** The routes of an app, and what else is in it. Throws when it has none. */
export const readApp = async (
  config: ResolvedConfig,
  appDirectory?: string
) => {
  const plugin = config.plugins.find(({ name }) => name === PLUGIN) as
    | { api: { app(): { appDir: string; typesDir: string | null } } }
    | undefined;
  const app = plugin?.api.app();
  const appDir = resolve(config.root, appDirectory || app?.appDir || 'src');

  const routeFiles: string[] = [];
  const source = createSource(config, () => routeFiles);
  const { root, real, show, reach } = source;
  const { sources, pages, tests } = scan(root, config);
  const objects = routeObjects(source, config, sources);

  let own: (RouterCode & Listed) | undefined;
  if (app || appDirectory) {
    const loaded = await loadRouteConfig({
      root: config.root,
      appDir,
      alias: config.resolve.alias,
    });
    if (!loaded.rootFile) {
      throw new Error(`@lithent/router: no root file in ${appDir}.`);
    }
    const partOf = async (path: string): Promise<RoutePart> => {
      const file = real(path);
      if (!isFile(file)) {
        throw new Error(
          `@lithent/router: ${show(real(loaded.routesFile))} names ${show(file)}, which does not exist.`
        );
      }
      routeFiles.push(file);
      return { file, provides: await objects.partsOf(file) };
    };
    const read = async (entries: RouteConfigEntry[]): Promise<RouteCode[]> => {
      const routes: RouteCode[] = [];
      for (const { path, index, caseSensitive, file, children } of entries) {
        routes.push({
          path,
          index,
          caseSensitive,
          parts: [await partOf(resolve(appDir, file))],
          children: children && (await read(children)),
        });
      }
      return routes;
    };
    own = {
      source: show(real(loaded.routesFile)),
      file: ROUTES_MODULE,
      routes: [
        {
          path: '',
          parts: [await partOf(loaded.rootFile)],
          children: await read(loaded.entries),
        },
      ],
      hash: false,
      listedIn: loaded.dependencies.map(real),
    };
  }
  const isLoaded = async (file: string) => {
    for (const page of pages) if ((await reach(page)).has(file)) return true;
    return false;
  };
  const written = await objects.readRouters(sources, isLoaded, own);
  const routers = [...(own ? [own] : []), ...written].map(
    (router): Router => ({
      listedIn: [],
      ...router,
      routes: withPatterns(router.routes),
    })
  );
  if (!routers.length) {
    throw new Error(
      `No routes found in ${config.root}. ` +
        `${config.configFile ? 'The Vite config has no lithentRouter()' : 'There is no Vite config with lithentRouter()'}, and no file gives route objects to createBrowserRouter() or another function of @lithent/router that makes a router. ` +
        'If the app is in another folder, name it with --root.'
    );
  }

  return { app, source, sources, pages, tests, objects, routeFiles, routers };
};
