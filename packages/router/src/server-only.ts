// Server-only modules in browser files (docs/ax-dx DC-2, #188). A file named
// `*.server.ts` or a folder named `.server` is for the server, as in React
// Router: the Vite plugin stops when a browser module imports one and shows
// the way to it. Runs in Node only.

import { basename, relative } from 'node:path';
import { isCSSRequest, normalizePath } from 'vite';
import type { Plugin, Rolldown } from 'vite';

type PluginContext = Rolldown.PluginContext;

/** The name of the plugin, on its own reports too. */
export const PLUGIN = 'lithent-router';

// Code and JSON, not a stylesheet or a picture that has the name.
const SERVER_FILE = /\.server(?:\.(?:[cm]?[jt]sx?|json5?))?$/;
const SERVER_DIR = /(?:^|\/)\.server\//;
/** Read as text or as a URL: the app asks for the file itself. */
const AS_FILE = /[?&](?:raw|url)(?:&|$)/;

const cleanId = (id: string) => normalizePath(id.split('?')[0]);

/** What the guard needs to know about the app. */
export type AppInfo = {
  root: string;
  serverLoaders: boolean;
  /** The dev server in the browser, or a build; neither under Vitest. */
  mode: 'dev' | 'build' | null;
  /** The virtual module that imports the route files. */
  routesModule: string;
  /** The URL patterns of a route file; empty for a layout, undefined for another file. */
  routeOf: (file: string) => string[] | undefined;
};

type ImportersOf = (id: string) => string[];

/** Whether a module is for the server only, by its place inside the project. */
export const isServerOnly = (id: string, root: string) => {
  if (id.startsWith('\0') || AS_FILE.test(id)) return false;
  const file = normalizePath(relative(root, cleanId(id)));
  return (
    !/(?:^|\/)node_modules\//.test(file) &&
    (SERVER_FILE.test(file) || SERVER_DIR.test(file))
  );
};

/**
 * The shortest way to a module: from the nearest route file above it, or from
 * an entry when no route leads there.
 */
const wayTo = (id: string, importersOf: ImportersOf, app: AppInfo) => {
  const seen = new Set([id]);
  const queue = [[id]];
  let entry: string[] | undefined;
  for (const way of queue) {
    if (app.routeOf(cleanId(way[0]))) return way;
    const importers = importersOf(way[0]);
    if (!importers.length) entry ||= way;
    for (const importer of importers) {
      if (seen.has(importer)) continue;
      seen.add(importer);
      queue.push([importer, ...way]);
    }
  }
  return entry || [id];
};

const show = (way: string[], app: AppInfo) =>
  way
    .map((id, i) => {
      const file = normalizePath(relative(app.root, cleanId(id)));
      const urls = app.routeOf(cleanId(id)) || [];
      const at = urls.length ? `  (${urls.join(', ')})` : '';
      return `  ${i ? '-> ' : ''}${file}${at}`;
    })
    .join('\n');

/** The error for a server-only module: one way per file that imports it. */
const serverOnlyMessage = (
  id: string,
  ways: string[][],
  app: AppInfo,
  worker: boolean
) => {
  const file = normalizePath(relative(app.root, cleanId(id)));
  return [
    `Server-only module in browser code: ${file}`,
    '',
    ...ways.flatMap(way => [show([...way, id], app), '']),
    worker
      ? 'A worker runs in the browser.'
      : app.serverLoaders
        ? "The router takes loader, action, middleware and headers out of the browser's copy of a route file, with the imports only they use. This import is still there."
        : 'serverLoaders is off, so the loaders of this app run in the browser too. To keep them on the server, set lithentRouter({ serverLoaders: true }).',
    'Fix the file that imports it:',
    '- For a value on the page, return it from a loader and read loaderData.',
    '- For a type, write `import type`.',
    '- If it has code for the server and code for the browser, or re-exports both, split it in two.',
    `Or, if the browser may have ${basename(file)}, take ".server" out of its path.`,
  ].join('\n');
};

/**
 * The error for route files with a server-only name. The browser gets every
 * route file, so the name would not keep its promise there.
 */
export const routeFileMessage = (files: string[], app: AppInfo) => {
  const name = basename(files[0]);
  const page = name.replace(/\.server(\.\w+)$/, '.[server]$1');
  return [
    `Route file with a server-only name: ${show([files[0]], app).trim()}`,
    ...files.slice(1).map(file => show([file], app)),
    '',
    'The browser gets every route file, so a route file cannot be server-only.',
    'Fix: if it is not a route, move it out of the routes folder, for example to src/data.',
    page === name
      ? 'If it is a route, move it out of the ".server" folder.'
      : `If it is a route, give it another name. ${page} has the same URL with flatRoutes().`,
  ].join('\n');
};

/** Vite's report about a Node module that a browser file imports. */
const EXTERNALIZED =
  /^Module "(.+?)" has been externalized for browser compatibility, imported by "(.+?)"/;

type Externalized = { module: string; importer: string };

/** Vite's report again, with the way from the route to the import. */
const externalizedMessage = (
  { module, importer }: Externalized,
  importersOf: ImportersOf,
  app: AppInfo
) =>
  [
    `Module "${module}" has been externalized for browser compatibility, imported by "${importer}".`,
    '',
    show(wayTo(importer, importersOf, app), app),
    `  -> ${module}`,
    '',
    `It is empty in the browser, and using it there fails. ${
      /\/node_modules\//.test(normalizePath(importer))
        ? 'If only the server needs this package, import it from a file with ".server" before its extension'
        : app.routeOf(cleanId(importer))
          ? `The browser gets this route file. Move the code that needs "${module}" to a file with ".server" before its extension, and call it from the loader, the action or the middleware`
          : 'If this file is only for the server, put ".server" before its extension'
    }: the build then stops when browser code imports it.`,
  ].join('\n');

/**
 * The checks, as hooks: part of the router's plugin, and a plugin of their own
 * in the build of a worker, which Vite makes without the app's plugins.
 */
export const serverOnlyGuard = (getApp: () => AppInfo, worker = false) => {
  /** Vite's reports per environment, until the build knows every import. */
  const reports = new Map<string, Externalized[]>();

  return {
    name: PLUGIN,
    transform(_code, id, options) {
      const app = getApp();
      if (options?.ssr || !isServerOnly(id, app.root)) return null;
      if (app.mode === 'dev' && this.environment.mode === 'dev') {
        const { moduleGraph } = this.environment;
        // A stylesheet that Tailwind makes from this file "imports" it too.
        const importersOf = (of: string) =>
          [...(moduleGraph.getModuleById(of)?.importers || [])].flatMap(
            ({ id }) => (id && !isCSSRequest(id) ? id : [])
          );
        const importers = importersOf(id);
        if (importers.includes(app.routesModule)) {
          this.error(routeFileMessage([id], app));
        }
        const ways = importers.map(from => wayTo(from, importersOf, app));
        // The graph keeps files the page no longer uses: routes come first.
        const live = ways.filter(way => app.routeOf(cleanId(way[0])));
        const shown = live.length ? live : ways;
        if (shown.length) {
          this.error({
            message: serverOnlyMessage(id, shown, app, worker),
            id: shown[0][shown[0].length - 1],
          });
        }
        // Nothing imports it: `server.warmup`, or its address was opened. Not
        // kept, so that this runs again once a file does. The time is ahead
        // because the times Vite gives to requests can be.
        const module = moduleGraph.getModuleById(id);
        if (module) {
          moduleGraph.invalidateModule(module, new Set(), Date.now() + 1000);
        }
      }
      // A build stops in `buildEnd`, when it knows the way to the module. Until
      // then the module is empty, so what it imports cannot fail first.
      if (app.mode === 'build' && !this.getModuleInfo(id)?.isEntry) {
        return { code: 'export {};', map: null };
      }
      return null;
    },
    onLog(_level, log) {
      const match = log.plugin !== PLUGIN && EXTERNALIZED.exec(log.message);
      if (!match) return undefined;
      // Reported in `buildEnd`, with the way to it.
      const { name } = (this as unknown as PluginContext).environment;
      const list = reports.get(name) || [];
      reports.set(name, [...list, { module: match[1], importer: match[2] }]);
      return false;
    },
    buildEnd(error) {
      const app = getApp();
      const { name, config } = this.environment;
      const importersOf = (id: string) => {
        const info = this.getModuleInfo(id);
        return info ? [...info.importers, ...info.dynamicImporters] : [];
      };
      for (const found of reports.get(name) || []) {
        this.warn(externalizedMessage(found, importersOf, app));
      }
      reports.delete(name);
      // After another error the build does not know every import.
      if (error || app.mode !== 'build') return;
      if (config.consumer === 'server') return;
      const messages = [...this.getModuleIds()].flatMap(id => {
        if (!isServerOnly(id, app.root)) return [];
        const importers = importersOf(id);
        if (importers.includes(app.routesModule)) {
          return routeFileMessage([id], app);
        }
        // The entry of a server build that does not say `ssr`.
        const entry = !worker && this.getModuleInfo(id)?.isEntry;
        if (!importers.length && entry) return [];
        const ways = importers.map(from => wayTo(from, importersOf, app));
        return serverOnlyMessage(id, ways.length ? ways : [[]], app, worker);
      });
      if (messages.length) this.error(messages.join('\n\n'));
    },
  } satisfies Plugin;
};
