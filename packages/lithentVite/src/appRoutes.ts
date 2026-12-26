// The structure of the app, for the MCP tool `lithent_get_routes`
// (docs/ax-dx DC-5, #188). The router that the app has reads it: this package
// does not depend on `@lithent/router`.

import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { ResolvedConfig, ViteDevServer } from 'vite';

/** `describeRoutes` of `@lithent/router/vite`: an address, a file or the app. */
export type DescribeRoutes = (options: {
  config: ResolvedConfig;
  target?: string;
}) => Promise<Record<string, unknown>>;

/**
 * Nothing when the app has no router, or one from before 0.10. Vite finds it,
 * as for the app's own imports: Node also looks in `NODE_PATH`, where pnpm puts
 * the packages of every other project of the workspace.
 */
export const findDescribeRoutes = async ({
  config,
  environments,
}: ViteDevServer): Promise<DescribeRoutes | undefined> => {
  try {
    // Not at the top: requiring this package must not load Vite, an ES module.
    const { createIdResolver } = await import('vite');
    const path = await createIdResolver(config)(
      environments.ssr,
      '@lithent/router/vite',
      join(config.root, 'index.html')
    );
    if (!path) return undefined;
    const { describeRoutes } = (await import(
      /* @vite-ignore */ pathToFileURL(path).href
    )) as { describeRoutes?: DescribeRoutes };
    return describeRoutes;
  } catch {
    return undefined;
  }
};
