// Runs the app's `routes.ts` in Node. The Vite plugin, `lithent-router typegen`
// and `lithent-router routes` (docs/ax-dx DC-4) read the routes through this.

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { normalizePath, runnerImport } from 'vite';
import type { InlineConfig } from 'vite';
import { joinPaths, normalizePathname } from './path';
import type { RouteConfig, RouteConfigEntry } from './routes';

const EXTENSIONS = ['.tsx', '.ts', '.jsx', '.js'];

const findFile = (base: string) =>
  EXTENSIONS.map(ext => base + ext).find(path => existsSync(path));

/** The URL pattern of a route below `parent`; a path with a leading "/" is whole. */
export const patternOf = (parent: string, path = '') =>
  normalizePathname(joinPaths(path.startsWith('/') ? [path] : [parent, path]));

/** The routes file and the root file of an app directory, when they exist. */
export const appFiles = (appDir: string) => ({
  routesFile: findFile(resolve(appDir, 'routes')),
  rootFile: findFile(resolve(appDir, 'root')),
});

export const loadRouteConfig = async ({
  root,
  appDir,
  alias,
}: {
  root: string;
  appDir: string;
  alias?: NonNullable<InlineConfig['resolve']>['alias'];
}) => {
  const { routesFile, rootFile } = appFiles(appDir);
  if (!routesFile) {
    throw new Error(`@lithent/router: no routes file in ${appDir}.`);
  }
  // flatRoutes() reads the app directory from here, as React Router's reads
  // it from its plugin (src/fs-routes.ts).
  (globalThis as Record<string, unknown>).__lithentRouterAppDirectory = appDir;
  const { module, dependencies } = await runnerImport<{
    default?: RouteConfig;
  }>(routesFile, {
    root,
    configFile: false,
    logLevel: 'error',
    ...(alias ? { resolve: { alias } } : null),
  });
  const entries: RouteConfigEntry[] | undefined = await module.default;
  if (!Array.isArray(entries)) {
    throw new Error(
      `@lithent/router: ${normalizePath(routesFile)} does not export an array of routes as its default. ` +
        'Export one, as in `export default flatRoutes()` or `export default [index("home.tsx")]`. ' +
        'An app that gives route objects to createBrowserRouter() has no use for this file.'
    );
  }
  return {
    routesFile,
    rootFile,
    entries,
    /** `routes.ts` and what it imports. */
    dependencies: [routesFile, ...dependencies].map(file =>
      normalizePath(resolve(root, file))
    ),
  };
};
