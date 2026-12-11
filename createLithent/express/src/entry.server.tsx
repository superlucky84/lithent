import { renderToString } from 'lithent/ssr';
import {
  StaticRouterProvider,
  createStaticHandler,
  routeAssets,
} from '@lithent/router/server';
import routes from 'virtual:lithent-router/routes';

const handler = createStaticHandler(routes);

export type Assets = {
  /** The browser entry's URL. */
  entry: string;
  /** dist/client/lithent-router-manifest.json in production. */
  manifest?: Parameters<typeof routeAssets>[0];
};

/** One request: a redirect, a `?_data=` response, or the page with its status. */
export async function render(request: Request, assets: Assets) {
  const context = await handler.query(request);
  if (context instanceof Response) return context;

  // Read the status and headers after rendering: a render error makes it 500.
  // `<Scripts />` in src/root.tsx emits hydration data, modulepreload links,
  // and the client entry script from the props passed here.
  const html = renderToString(
    <StaticRouterProvider
      context={context}
      entry={assets.entry}
      manifest={assets.manifest}
    />
  );
  const { styles } = assets.manifest
    ? routeAssets(assets.manifest, context)
    : { styles: [] };
  const head = styles
    .map(href => `<link rel="stylesheet" href="${href}">`)
    .join('');

  // Replacer function: a replacement string would expand `$'` and similar
  // patterns that can appear in rendered markup.
  const page = head ? html.replace('</head>', () => `${head}</head>`) : html;

  const headers = new Headers(context.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');

  return new Response(`<!doctype html>${page}`, {
    status: context.statusCode,
    headers,
  });
}
