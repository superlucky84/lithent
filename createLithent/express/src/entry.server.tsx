import { renderToString } from 'lithent/ssr';
import {
  StaticRouterProvider,
  createStaticHandler,
  routeAssets,
  serializeHydrationData,
} from '@lithent/router/server';
import routes from 'virtual:lithent-router/routes';

const handler = createStaticHandler(routes);

export type Assets = {
  /** The browser entry's URL. */
  entry: string;
  /** dist/client/lithent-router-manifest.json in production. */
  manifest?: Parameters<typeof routeAssets>[0];
};

/** One request: a redirect, or the page with its status. */
export async function render(request: Request, assets: Assets) {
  const context = await handler.query(request);
  if (context instanceof Response) return context;

  // Read the status after rendering: a render error makes it 500.
  const html = renderToString(<StaticRouterProvider context={context} />);
  const { modules, styles } = assets.manifest
    ? routeAssets(assets.manifest, context)
    : { modules: [], styles: [] };
  const head =
    styles.map(href => `<link rel="stylesheet" href="${href}">`).join('') +
    modules.map(href => `<link rel="modulepreload" href="${href}">`).join('');
  const scripts =
    `<script>window.__lithentRouterState = ${serializeHydrationData(context)}</script>` +
    `<script type="module" src="${assets.entry}"></script>`;

  // Replacer functions: a replacement string would expand `$'` and similar
  // patterns that can appear in the data.
  const page = html
    .replace('</head>', () => `${head}</head>`)
    .replace('</body>', () => `${scripts}</body>`);

  return new Response(`<!doctype html>${page}`, {
    status: context.statusCode,
    headers: { 'Content-Type': 'text/html; charset=utf-8' },
  });
}
