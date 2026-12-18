import { renderToString } from 'lithent/ssr';
import {
  StaticRouterProvider,
  createStaticHandler,
  routeAssets,
} from '@lithent/router/server';
import routes from 'virtual:lithent-router/routes';

const handler = createStaticHandler(routes);

export type Assets = {
  entry: string;
  manifest?: Parameters<typeof routeAssets>[0];
};

export async function render(request: Request, assets: Assets) {
  const context = await handler.query(request);
  if (context instanceof Response) return context;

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
  const page = head ? html.replace('</head>', () => `${head}</head>`) : html;

  const headers = new Headers(context.headers);
  headers.set('Content-Type', 'text/html; charset=utf-8');

  return new Response(`<!doctype html>${page}`, {
    status: context.statusCode,
    headers,
  });
}
