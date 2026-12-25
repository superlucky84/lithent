// Server-only modules in browser files (docs/ax-dx DC-2, #188). A file named
// `*.server.*` or a folder named `.server` is for the server, as in React
// Router: the Vite plugin stops when a browser module imports one and shows
// the way to it. Runs in Node only.

import { relative } from 'node:path';
import { normalizePath } from 'vite';

const SERVER_FILE = /\.server(?:\.\w+)?$/;
const SERVER_DIR = /(?:^|\/)\.server\//;

const cleanId = (id: string) => normalizePath(id.split('?')[0]);

/** What the messages need to know about the app. */
export type AppInfo = {
  root: string;
  serverLoaders: boolean;
  /** The URL patterns of a route file; empty for a layout, undefined for another file. */
  routeOf: (file: string) => string[] | undefined;
};

/** Whether a module is for the server only, by its place inside the project. */
export const isServerOnly = (id: string, root: string) => {
  if (id.startsWith('\0')) return false;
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
const wayTo = (
  id: string,
  importersOf: (id: string) => Iterable<string>,
  app: AppInfo
) => {
  const seen = new Set([id]);
  const queue = [[id]];
  let entry: string[] | undefined;
  for (const way of queue) {
    if (app.routeOf(cleanId(way[0]))) return way;
    const importers = [...importersOf(way[0])];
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
export const serverOnlyMessage = (
  id: string,
  importers: string[],
  importersOf: (id: string) => Iterable<string>,
  app: AppInfo
) => {
  const file = normalizePath(relative(app.root, cleanId(id)));
  const ways = importers.map(importer => [
    ...wayTo(importer, importersOf, app),
    id,
  ]);
  return [
    `Server-only module in browser code: ${file}`,
    '',
    ...ways.flatMap(way => [show(way, app), '']),
    app.serverLoaders
      ? 'The router takes loader, action, middleware and headers out of browser files, with the imports only they use. Other code still uses this module.'
      : 'serverLoaders is off, so the loaders of this app run in the browser too. To keep them on the server, set lithentRouter({ serverLoaders: true }).',
    'Fix: read the value in a loader and use loaderData, or move what the browser needs to a file without ".server" in its path.',
  ].join('\n');
};

/** Vite's report about a Node module that a browser file imports. */
const EXTERNALIZED =
  /^Module "(.+?)" has been externalized for browser compatibility, imported by "(.+?)"/;

export const parseExternalized = (message: string) => {
  const match = EXTERNALIZED.exec(message);
  return match && { module: match[1], importer: match[2] };
};

/** Vite's report again, with the way from the route to the import. */
export const externalizedMessage = (
  { module, importer }: { module: string; importer: string },
  importersOf: (id: string) => Iterable<string>,
  app: AppInfo
) =>
  [
    `Module "${module}" has been externalized for browser compatibility, imported by "${importer}".`,
    '',
    show(wayTo(importer, importersOf, app), app),
    `  -> ${module}`,
    '',
    'It is empty in the browser, and using it there fails. If this file is only for the server, put ".server" before its extension: the build then stops when browser code imports it.',
  ].join('\n');
