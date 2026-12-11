import { existsSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { ROUTE_EXTENSIONS, flatRoutesFromFiles } from './flat-routes';
import type { RouteConfigEntry } from './routes';

// `@lithent/router/fs-routes`: React Router's `flatRoutes()` for `routes.ts`
// (docs/router DESIGN §11). The app directory comes from the Vite plugin,
// which sets it before it runs `routes.ts`, as React Router's plugin does.

export type FlatRoutesOptions = {
  /** Globs, relative to the app directory, of files that are not routes. Dotfiles never are. */
  ignoredRouteFiles?: string[];
  /** The routes directory, relative to the app directory. Default `routes`. */
  rootDirectory?: string;
};

// Set by the Vite plugin (src/vite.ts) before it runs routes.ts.
const APP_DIRECTORY_KEY = '__lithentRouterAppDirectory';

/**
 * Routes from the files in `src/routes` (React Router's flat routes: `.` nests,
 * `$param`, `_index`, `_pathless`, `parent_.child`, `$` splat, `($optional)`,
 * `[escaped]`, and a folder with a `route` module is one route).
 */
export const flatRoutes = async ({
  ignoredRouteFiles = [],
  rootDirectory = 'routes',
}: FlatRoutesOptions = {}): Promise<RouteConfigEntry[]> => {
  const appDirectory = (globalThis as Record<string, unknown>)[
    APP_DIRECTORY_KEY
  ] as string | undefined;
  if (!appDirectory) {
    throw new Error(
      'flatRoutes() runs in routes.ts, loaded by the @lithent/router/vite plugin.'
    );
  }
  const directory = resolve(appDirectory, rootDirectory);
  if (!existsSync(directory)) return [];
  if (
    !ROUTE_EXTENSIONS.some(ext => existsSync(join(appDirectory, 'root' + ext)))
  ) {
    throw new Error(
      `No root route module in the app directory ${appDirectory}.`
    );
  }
  const prefix = relative(appDirectory, directory).replace(/\\/g, '/');

  // Every file directly in the routes directory, and what each folder holds.
  const files: string[] = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = `${prefix}/${entry.name}`;
    if (entry.isFile()) {
      files.push(path);
    } else if (entry.isDirectory()) {
      for (const name of readdirSync(join(directory, entry.name))) {
        files.push(`${path}/${name}`);
      }
    }
  }
  return flatRoutesFromFiles(files, { prefix, ignoredRouteFiles });
};
