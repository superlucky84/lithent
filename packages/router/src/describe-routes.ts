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
import type { Gate, Link } from './source';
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
  /** The files it uses that register AI tools, in the answer for an address. */
  toolFiles?: { file: string; tools: string[] }[];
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
/** Not a part of the app: a type file, or a story with a router of its own. */
const ASIDE = /\.(?:d\.[cm]?ts|stories\.[cm]?[jt]sx?)$/;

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
  const { sources, pages, tests } = scan(root, config);
  const objects = routeObjects(source, config, sources);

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

  // --- files and tests ---------------------------------------------------------

  const everythingIn = (path: string): Link => ({ to: path, names: null });

  // Where each router lists its routes. A page that imports the router, to call
  // `router.navigate()`, leads back to the list and from there to every other
  // page. It does not use them: no way goes on that came through such a file. A
  // test that imports the router itself does use them. For this each router has
  // a bit that marks the ways through its routes.
  type Way = {
    bit: bigint;
    parts: RoutePart[];
    /** The files that list the routes. */
    lists: Set<string>;
    /** The route objects. */
    nodes: Set<AstNode>;
    /** What the routes use. */
    used: Set<string>;
    /** What the app uses besides what is in the lists of the routers. */
    front: Set<string>;
  };
  /** Every route object, by its file. */
  const objectsIn = new Map<string, Set<AstNode>>();
  /** The routers that list routes in a file, and that use it. */
  const listedBy = new Map<string, bigint>();
  const usedBy = new Map<string, bigint>();
  const mark = (marks: Map<string, bigint>, file: string, bit: bigint) =>
    marks.set(file, (marks.get(file) || 0n) | bit);

  const ways = routers.map(({ routes, listedIn }, i): Way => {
    const bit = 1n << BigInt(i);
    const lists = new Set(listedIn);
    if (listedIn.length) lists.add(ROUTES_MODULE);
    const nodes = new Set<AstNode>();
    const parts: RoutePart[] = [];
    const visit = (list: Route[]) => {
      for (const { place, parts: given, children = [] } of list) {
        if (place) {
          lists.add(place.file);
          nodes.add(place.node);
          const written = objectsIn.get(place.file) || new Set();
          objectsIn.set(place.file, written.add(place.node));
        }
        parts.push(...given);
        visit(children);
      }
    };
    visit(routes);
    for (const file of lists) mark(listedBy, file, bit);
    return { bit, parts, lists, nodes, used: new Set(), front: new Set() };
  });

  const gate: Gate = (path, marks) =>
    (listedBy.get(path) || 0n) & marks
      ? undefined
      : marks | (usedBy.get(path) || 0n);

  /** Where parts lead: from their files, or from their code in the route objects. */
  const followParts = async (parts: RoutePart[], { bit, nodes }: Way) => {
    const files: Link[] = [];
    const code: Link[] = [];
    for (const part of parts) {
      if (!part.code) files.push(everythingIn(part.file));
      else code.push(...(await objects.linksOf(part.code, nodes)).links);
    }
    // The file of a part may list routes too: marked from there on.
    const found = await follow(files, (path, marks) => {
      const after = gate(path, marks);
      return after === undefined ? undefined : after | bit;
    });
    for (const file of await follow(code, gate, bit)) found.add(file);
    return found;
  };

  /** Where files lead besides the routes that are listed on the way. */
  const followBesides = async (links: Link[], stops: Iterable<string> = []) => {
    const found = new Set<string>();
    const opened = new Set(stops);
    while (links.length) {
      const lists = new Set<string>();
      const files = await follow(links, path => {
        if (!opened.has(path) && listedBy.has(path)) lists.add(path);
        return opened.has(path) || listedBy.has(path) ? undefined : 0n;
      });
      files.forEach(file => found.add(file));
      links = [];
      for (const list of lists) {
        opened.add(list);
        found.add(list);
        links.push(...(await linksBesides(list)));
      }
    }
    return found;
  };
  /** Nothing for the list of an app with `routes.ts`: it holds only routes. */
  const linksBesides = async (list: string) => {
    const nodes = objectsIn.get(list);
    return nodes ? objects.linksBesides(await load(list), nodes) : [];
  };

  for (const way of ways) {
    const { parts, lists, used } = way;
    for (const file of await followParts(parts, way)) used.add(file);
    // From the pages of the app. Without one, from what no route uses.
    let starts = [];
    for (const page of pages) {
      const files = await reach(page);
      if ([...lists].some(list => files.has(list))) starts.push(page);
    }
    if (!starts.length) starts = sources.filter(file => !used.has(file));
    way.front = await followBesides(starts.map(everythingIn));
  }
  for (const { bit, used, front } of ways) {
    for (const file of used) if (!front.has(file)) mark(usedBy, file, bit);
  }

  /** The files this answer comes from. */
  const seen = new Set<string>();
  const see = (files: Iterable<string>) => {
    for (const file of files) seen.add(file);
  };

  let usedByTests: { test: string; files: Set<string> }[] | undefined;
  const testsOf = async (file: string) => {
    if (!usedByTests) {
      usedByTests = [];
      for (const test of tests) {
        const files = await follow([everythingIn(test)], gate);
        usedByTests.push({ test, files });
        see(files);
      }
    }
    return usedByTests
      .filter(({ test, files }) => test !== file && files.has(file))
      .map(({ test }) => show(test));
  };

  const typesDir = app
    ? app.typesDir
    : appDirectory
      ? resolve(config.root, DEFAULT_TYPEGEN_DIR)
      : null;

  /** The AI tools of the components and other files that a part uses. */
  const toolFilesOf = async (part: RoutePart, way: Way) => {
    const found: { file: string; tools: string[] }[] = [];
    const files = await followParts([part], way);
    see(files);
    for (const path of [...files].sort()) {
      if (path === part.file || !SCRIPT.test(path)) continue;
      const tools = await objects.toolsOfFile(path);
      if (tools.length) found.push({ file: show(path), tools });
    }
    return found;
  };

  const reportPart = async (
    part: RoutePart,
    way: Way,
    isAddress: boolean
  ): Promise<RouteFileReport> => {
    const { file, provides, code } = part;
    seen.add(file);
    const tools = code
      ? await objects.toolsIn((await objects.linksOf(code, way.nodes)).nodes)
      : await objects.toolsOfFile(file);
    const toolFiles = isAddress ? await toolFilesOf(part, way) : [];
    const types =
      isAddress &&
      typesDir &&
      routeFiles.includes(file) &&
      typesFileOf(root, real(typesDir), file);
    const importedBy = await testsOf(file);
    return {
      file: show(file),
      ...(provides && { provides }),
      ...(tools.length && { tools }),
      ...(toolFiles.length && { toolFiles }),
      ...(types && { types: show(types) }),
      ...(importedBy.length && { tests: importedBy }),
    } as RouteFileReport;
  };

  const placeOf = ({ place }: Route) =>
    place && `${show(place.file)}:${place.line}`;

  const reportRoute = async (
    route: Route,
    way: Way,
    isAddress: boolean
  ): Promise<RouteReport> => {
    const files: RouteFileReport[] = [];
    for (const part of route.parts) {
      files.push(await reportPart(part, way, isAddress));
    }
    const at = placeOf(route);
    return {
      ...(isScreen(route) && { path: route.pattern }),
      ...(route.index && { index: true as const }),
      ...(at && { at }),
      files,
    };
  };

  const reportTree = async (
    routes: Route[],
    way: Way
  ): Promise<RouteReport[]> => {
    const reports: RouteReport[] = [];
    for (const route of routes) {
      const report = await reportRoute(route, way, false);
      if (route.children?.length) {
        report.children = await reportTree(route.children, way);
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
    for (const [i, { source, routes }] of routers.entries()) {
      reports.push({ source, routes: await reportTree(routes, ways[i]) });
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
    const { publicDir } = config;
    if (publicDir && path.startsWith(`${real(publicDir)}/`)) {
      gaps.set(
        `${show(path)} is in the public folder: code names it by its address, which is not looked for`,
        null
      );
    }
    const reports: RoutesReport['routers'] = [];
    for (const [i, { source, routes }] of routers.entries()) {
      const way = ways[i];
      const { lists, used, front } = way;
      const through = new Map<string, Set<string>>();
      const add = (name: string, screens: string[]) => {
        const paths = through.get(name) || new Set();
        screens.forEach(screen => paths.add(screen));
        through.set(name, paths);
      };

      // The files that load the routes, and what they use besides them.
      if (lists.has(path)) add(show(path), allScreens(routes));
      see(lists);
      see(used);
      for (const list of lists) {
        const links = await linksBesides(list);
        const files = await followBesides(links, lists);
        see(files);
        if (files.has(path)) add(show(list), allScreens(routes));
      }
      const loaders: string[] = [];
      for (const other of sources) {
        // Not a page that imports the router.
        if (lists.has(other) || (used.has(other) && !front.has(other))) {
          continue;
        }
        const files = await reach(other);
        if (![...lists].some(list => files.has(list))) continue;
        see(files);
        loaders.push(other);
      }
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
        const files = await followBesides([everythingIn(entry)], lists);
        if (files.has(path)) add(show(entry), allScreens(routes));
      }
      // What a page names itself, besides the scripts that load the routes.
      for (const page of pages) {
        const files = await reach(page);
        if (![...lists].some(list => files.has(list))) continue;
        see(files);
        const own = await followBesides(
          [everythingIn(page)],
          new Set([...lists, ...entries])
        );
        if (own.has(path)) add(show(page), allScreens(routes));
      }

      const visit = async (route: Route): Promise<void> => {
        for (const part of route.parts) {
          if ((await followParts([part], way)).has(path)) {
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
  for (const [i, router] of routers.entries()) {
    const { source, routes, basename, basenameAt, hash } = router;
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
      chain.push(await reportRoute(route, ways[i], true));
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
