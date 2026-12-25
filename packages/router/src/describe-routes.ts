// The structure of an app: which files make a screen, and which screens use a
// file (docs/ax-dx DC-4, DC-5, #188). `lithent-router routes` and the MCP tool
// of @lithent/lithent-vite both give what this returns. Runs in Node only.

import { existsSync, readdirSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { normalizePath, searchForWorkspaceRoot } from 'vite';
import type { ResolvedConfig } from 'vite';
import { matchRoutes } from './match';
import { parsePath, stripBasename } from './path';
import { loadRouteConfig, patternOf } from './route-config';
import { routeObjects } from './route-objects';
import type { RouteCode, RoutePart, RouterCode } from './route-objects';
import type { RouteConfigEntry } from './routes';
import { PLUGIN } from './server-only';
import type { AstNode } from './split-route';
import { ROUTES_MODULE, createSource } from './source';
import { DEFAULT_TYPEGEN_DIR, typesFileOf } from './typegen';

/** One file of a route. Paths are relative to the project root. */
export type RouteFileReport = {
  file: string;
  /** What the route takes from it, by the names of a route object. */
  provides?: string[];
  /** The AI tools this file registers. */
  tools?: string[];
  /** Its `+types` file, in the answer for an address. */
  types?: string;
  /** The tests that import it, also through other files. */
  tests?: string[];
};

export type RouteReport = {
  /** The whole pattern; none for a layout without a path. */
  path?: string;
  index?: true;
  /** Where the route object is, in an app that writes them itself. */
  at?: string;
  files: RouteFileReport[];
  children?: RouteReport[];
};

export type RoutesReport = {
  /** The address that was asked for. */
  address?: string;
  /** The file that was asked for. */
  file?: string;
  /** One for each router of the app that has an answer. */
  routers: {
    /** Where the routes are written. */
    source: string;
    /** For an address: the pattern it matches, and its params. */
    path?: string;
    params?: Record<string, string>;
    /** From the layout to the page, or every route of the app. */
    routes?: RouteReport[];
    /** For a file: the screens that use it, and through which file. */
    uses?: { through: string; paths: string[] }[];
  }[];
  /** For a file: the tests that import it. */
  tests?: string[];
  /** What could not be followed, so that a file may be missing above. */
  gaps?: string[];
};

export type DescribeRoutesOptions = {
  /** The resolved config of the app: `server.config`, or `resolveConfig()`. */
  config: ResolvedConfig;
  /** An address or a file. The whole app without one. */
  target?: string;
  /** Where a relative file starts. Defaults to the project root. */
  cwd?: string;
  /** Overrides the `appDirectory` of the plugin. */
  appDirectory?: string;
};

type Route = RouteCode & { pattern: string; children?: Route[] };
type Listed = {
  /** `routes.ts` and what it imports, when the routes come from there. */
  listedIn: string[];
};
type Router = Omit<RouterCode, 'routes'> & Listed & { routes: Route[] };

const SCRIPT = /\.[cm]?[jt]sx?$/;
const TEST = /\.(?:test|spec)\.[cm]?[jt]sx?$/;

const isFile = (path: string) => existsSync(path) && statSync(path).isFile();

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
      else if (SCRIPT.test(entry.name) && !/\.d\.[cm]?ts$/.test(entry.name)) {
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
const isScreen = (route: Route) => route.index || route.path != null;

const screensOf = (route: Route): string[] => [
  ...(isScreen(route) ? [route.pattern] : []),
  ...(route.children || []).flatMap(screensOf),
];

const allScreens = (routes: Route[]) => [...new Set(routes.flatMap(screensOf))];

/**
 * Describes the routes of an app without running it: `routes.ts` runs, the
 * rest is read. Throws when the routes cannot be read as a whole.
 */
export const describeRoutes = async ({
  config,
  target,
  cwd,
  appDirectory,
}: DescribeRoutesOptions): Promise<RoutesReport> => {
  const plugin = config.plugins.find(({ name }) => name === PLUGIN) as
    | { api: { app(): { appDir: string; typesDir: string | null } } }
    | undefined;
  const app = plugin?.api.app();
  const appDir = resolve(config.root, appDirectory || app?.appDir || 'src');

  const routeFiles: string[] = [];
  const source = createSource(config, () => routeFiles);
  const { root, real, show, load, reach, follow, gaps } = source;
  const objects = routeObjects(source, config);
  const { sources, pages, tests } = scan(root, config);

  // --- the routes --------------------------------------------------------------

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
  const written = await objects.readRouters(sources, own);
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
        'The Vite config has no lithentRouter(), and no file gives route objects to createBrowserRouter() or another function of @lithent/router that makes a router.'
    );
  }

  // --- files and tests ---------------------------------------------------------

  /** The files this answer comes from. */
  const seen = new Set<string>();
  const reachOf = async (file: string) => {
    const files = await reach(file);
    files.forEach(file => seen.add(file));
    return files;
  };

  const testsOf = async (file: string) => {
    const found: string[] = [];
    for (const test of tests) {
      const files = await reachOf(test);
      if (test !== file && files.has(file)) found.push(show(test));
    }
    return found;
  };

  const typesDir = app
    ? app.typesDir
    : appDirectory
      ? resolve(config.root, DEFAULT_TYPEGEN_DIR)
      : null;

  const reportPart = async (
    { file, provides, code }: RoutePart,
    withTypes: boolean
  ): Promise<RouteFileReport> => {
    seen.add(file);
    const tools = code
      ? await objects.toolsIn((await objects.linksOf(code)).nodes)
      : await objects.toolsOfFile(file);
    const types =
      withTypes &&
      typesDir &&
      routeFiles.includes(file) &&
      typesFileOf(root, real(typesDir), file);
    const importedBy = await testsOf(file);
    return {
      file: show(file),
      ...(provides && { provides }),
      ...(tools.length && { tools }),
      ...(types && { types: show(types) }),
      ...(importedBy.length && { tests: importedBy }),
    } as RouteFileReport;
  };

  const placeOf = ({ place }: Route) =>
    place && `${show(place.file)}:${place.line}`;

  const reportRoute = async (
    route: Route,
    withTypes: boolean
  ): Promise<RouteReport> => {
    const files: RouteFileReport[] = [];
    for (const part of route.parts) {
      files.push(await reportPart(part, withTypes));
    }
    const at = placeOf(route);
    return {
      ...(isScreen(route) && { path: route.pattern }),
      ...(route.index && { index: true as const }),
      ...(at && { at }),
      files,
    };
  };

  const reportTree = async (routes: Route[]): Promise<RouteReport[]> => {
    const reports: RouteReport[] = [];
    for (const route of routes) {
      const report = await reportRoute(route, false);
      if (route.children?.length) {
        report.children = await reportTree(route.children);
      }
      reports.push(report);
    }
    return reports;
  };

  /** Every script was looked at; what another one could not follow is left out. */
  const finish = (report: RoutesReport): RoutesReport => {
    const left = [...gaps]
      .filter(([, file]) => !file || seen.has(file))
      .map(([gap]) => gap)
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }));
    return left.length ? { ...report, gaps: left } : report;
  };

  // --- the whole app -----------------------------------------------------------

  if (target === undefined) {
    const reports: RoutesReport['routers'] = [];
    for (const { source, routes } of routers) {
      reports.push({ source, routes: await reportTree(routes) });
    }
    return finish({ routers: reports });
  }

  // --- a file ------------------------------------------------------------------

  const workspace = `${real(searchForWorkspaceRoot(root))}/`;
  const file = [resolve(cwd || root, target), resolve(root, target)].find(
    path => isFile(path) && real(path).startsWith(workspace)
  );
  if (file) {
    const path = real(file);
    /** Whether a part of a route is the file or leads to it. */
    const uses = async ({ file, code }: RoutePart) =>
      code
        ? (await follow((await objects.linksOf(code)).links)).has(path)
        : (await reach(file)).has(path);

    // Every route object by its file: what a router leads to besides them must
    // not have those of another router in the same file.
    const written = new Map<string, Set<AstNode>>();
    const placesOf = (list: Route[]): string[] =>
      list.flatMap(({ place, children = [] }) => {
        const below = placesOf(children);
        if (!place) return below;
        const nodes = written.get(place.file) || new Set();
        written.set(place.file, nodes.add(place.node));
        return [place.file, ...below];
      });
    const places = routers.map(({ routes }) => new Set(placesOf(routes)));

    const reports: RoutesReport['routers'] = [];
    for (const [i, { source, routes, listedIn }] of routers.entries()) {
      const through = new Map<string, Set<string>>();
      const add = (name: string, screens: string[]) => {
        const paths = through.get(name) || new Set();
        screens.forEach(screen => paths.add(screen));
        through.set(name, paths);
      };

      // The files that load the routes, and what they use besides them.
      const lists = new Set([
        ...listedIn,
        ...(listedIn.length ? [ROUTES_MODULE] : []),
        ...places[i],
      ]);
      if (lists.has(path)) add(show(path), allScreens(routes));
      for (const list of places[i]) {
        const links = await objects.linksBesides(
          await load(list),
          written.get(list)!
        );
        if ((await follow(links, lists)).has(path)) {
          add(show(list), allScreens(routes));
        }
      }
      const loaders: string[] = [];
      for (const other of sources) {
        if (lists.has(other)) continue;
        const files = await reach(other);
        if ([...lists].some(list => files.has(list))) loaders.push(other);
      }
      for (const start of [...lists, ...loaders]) await reachOf(start);
      const entries: string[] = [];
      for (const loader of loaders) {
        const above = await Promise.all(
          loaders.map(
            async other =>
              other !== loader &&
              (await reach(other)).has(loader) &&
              !(await reach(loader)).has(other)
          )
        );
        if (!above.includes(true)) entries.push(loader);
      }
      for (const entry of entries) {
        const files = await follow([{ to: entry, names: null }], lists);
        if (files.has(path)) add(show(entry), allScreens(routes));
      }
      // What a page names itself, besides the scripts that load the routes.
      for (const page of pages) {
        const files = await reach(page);
        if (![...lists].some(list => files.has(list))) continue;
        await reachOf(page);
        const own = await follow(
          [{ to: page, names: null }],
          new Set([...lists, ...entries])
        );
        if (own.has(path)) add(show(page), allScreens(routes));
      }

      const visit = async (route: Route): Promise<void> => {
        for (const part of route.parts) {
          if (await uses(part)) {
            add(
              part.code ? placeOf(route)! : show(part.file),
              allScreens([route])
            );
          }
        }
        for (const child of route.children || []) await visit(child);
      };
      for (const route of routes) await visit(route);

      if (through.size) {
        reports.push({
          source,
          uses: [...through].map(([through, paths]) => ({
            through,
            paths: [...paths],
          })),
        });
      }
    }
    return finish({
      file: show(path),
      routers: reports,
      tests: await testsOf(path),
    });
  }

  // --- an address --------------------------------------------------------------

  const url = /^https?:\/\//i.test(target) ? new URL(target) : null;
  if (!url && !/^#?\//.test(target)) {
    throw new Error(
      `No file "${target}" in ${config.root}. An address starts with "/" or "http://".`
    );
  }
  const reports: RoutesReport['routers'] = [];
  for (const { source, routes, basename, basenameAt, hash } of routers) {
    if (basenameAt) {
      gaps.set(
        `${basenameAt} may have a basename that is not written out in the code: give the address without it`,
        null
      );
    }
    const address = url
      ? hash
        ? url.hash.slice(1)
        : url.pathname
      : target.replace(/^#/, '');
    const { pathname = '/' } = parsePath(address);
    const matches = matchRoutes(routes, {
      pathname: stripBasename(pathname, basename || '/') ?? pathname,
    });
    if (!matches) continue;
    const chain: RouteReport[] = [];
    for (const { route } of matches) {
      chain.push(await reportRoute(route, true));
    }
    const { route, params } = matches[matches.length - 1];
    reports.push({
      source,
      path: route.pattern,
      params: params as Record<string, string>,
      routes: chain,
    });
  }
  return finish({ address: target, routers: reports });
};
