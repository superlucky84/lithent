import {
  createStaticHandler,
  StaticRouterProvider,
} from '@lithent/router/server';
import { requestPipeline } from '@lithent/router/fp';
import { renderToString } from 'lithent/ssr';
import routes from 'virtual:lithent-router/routes';

const handler = createStaticHandler(routes, { pipeline: requestPipeline });
export async function render(request: Request) {
  const context = await handler.query(request);
  if (context instanceof Response) return context;
  context.headers.set('Content-Type', 'text/html; charset=utf-8');
  context.headers.set('Cache-Control', 'private, no-store');
  return new Response(
    '<!doctype html>' +
      renderToString(
        <StaticRouterProvider context={context} entry="/app/entry.client.tsx" />
      ),
    { status: context.statusCode, headers: context.headers }
  );
}
