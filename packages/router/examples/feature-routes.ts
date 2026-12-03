import { readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { index, prefix, route } from '@lithent/router/routes';
import type { RouteConfigEntry } from '@lithent/router/routes';

/**
 * Routes from folders, as an example of your own convention: every
 * `page.tsx` under `features/` is a page, its folders are the URL, a
 * `[name]` folder is a param, and a `layout.tsx` wraps everything in and
 * below its folder (it draws `<Outlet />`). Folder depth is nesting.
 *
 *   features/page.tsx                  /
 *   features/blog/page.tsx             /blog
 *   features/blog/[slug]/page.tsx      /blog/:slug
 *   features/account/layout.tsx        the layout of /account/*
 *   features/account/settings/page.tsx /account/settings
 */
export const featureRoutes = (
  appDirectory: string,
  directory = 'features'
): RouteConfigEntry[] => {
  const scan = (dir: string, segment: string): RouteConfigEntry[] => {
    const names = readdirSync(join(appDirectory, dir)).sort();
    const routes = [
      ...(names.includes('page.tsx') ? [index(`${dir}/page.tsx`)] : []),
      ...names
        .filter(name => statSync(join(appDirectory, dir, name)).isDirectory())
        .flatMap(name =>
          scan(`${dir}/${name}`, name.replace(/^\[(\w+)\]$/, ':$1'))
        ),
    ];
    if (names.includes('layout.tsx')) {
      return [route(segment || null, `${dir}/layout.tsx`, routes)];
    }
    return segment ? prefix(segment, routes) : routes;
  };
  return scan(directory, '');
};
