# @lithent/router

Nested routes, data loaders and code splitting for [lithent](https://github.com/superlucky84/lithent),
modeled on React Router's data and framework modes. It works on both cores
(`lithent` and `lithent-concurrent`) and with server rendering.

```bash
npm install @lithent/router lithent
```

## Data mode

```tsx
import { mount, render } from 'lithent';
import {
  createBrowserRouter,
  RouterProvider,
  Outlet,
  Link,
  useNavigation,
} from '@lithent/router';
import type { LoaderFunctionArgs, RouteProps } from '@lithent/router';

const Layout = mount(() => {
  const navigation = useNavigation(); // { value }, exact from the first render
  return () => (
    <main aria-busy={navigation.value.state !== 'idle'}>
      <Link to="/pasta">Pasta</Link>
      <Outlet />
    </main>
  );
});

const loader = async ({ params }: LoaderFunctionArgs) => ({
  title: params.category!,
});
const Category = mount<RouteProps<typeof loader>>((_renew, props) => () => (
  <h1>{props.loaderData.title}</h1>
));

const router = createBrowserRouter([
  {
    path: '/',
    Component: Layout,
    children: [
      { path: ':category', Component: Category, loader },
      { path: 'about', lazy: () => import('./about') },
    ],
  },
]);

render(<RouterProvider router={router} />, document.getElementById('root')!);
```

Route components get `loaderData`, `params` and `matches` as props. A route's
`ErrorBoundary` draws loader errors and errors thrown while the route renders.
A root route that draws the whole document puts `<html>` in a `Layout` export,
as in React Router: its component, error view and fallback are drawn inside it,
so the document stays when one replaces another.

## Framework mode

```ts
// vite.config.ts
import lithentRouter from '@lithent/router/vite';
export default { plugins: [lithentRouter()] }; // app directory: src
```

```ts
// src/routes.ts
import { index, route } from '@lithent/router/routes';
import { flatRoutes } from '@lithent/router/fs-routes';

export default [
  index('routes/home.tsx'),
  route(':category', 'routes/category.tsx'),
  ...(await flatRoutes({ rootDirectory: 'pages' })),
];
```

The plugin serves the routes as `virtual:lithent-router/routes`, splits every
route into its own chunk and writes `lithent-router-manifest.json` for the
server. `flatRoutes()` follows React Router's flat routes convention.

## Server rendering

```tsx
import {
  createStaticHandler,
  StaticRouterProvider,
  serializeHydrationData,
} from '@lithent/router/server';
import { renderToString } from 'lithent/ssr';

const context = await createStaticHandler(routes).query(request);
if (context instanceof Response) return context; // a redirect
const html = renderToString(<StaticRouterProvider context={context} />);
const data = serializeHydrationData(context); // for createBrowserRouter's hydrationData
// respond with context.statusCode, read after rendering
```

On a Node server (Express, Fastify, Koa, `node:http`), `@lithent/router/node`
turns its request into a `Request` and sends a `Response` back:

```ts
import { sendResponse, toRequest } from '@lithent/router/node';

app.use(async (req, res) => {
  const context = await handler.query(toRequest(req, res));
  if (context instanceof Response) return sendResponse(res, context);
  const html = renderToString(<StaticRouterProvider context={context} />);
  await sendResponse(res, new Response(html, {
    status: context.statusCode,
    headers: { 'content-type': 'text/html' },
  }));
});
```

Servers built on `Request` and `Response` (Hono, Bun, Deno, Workers) pass
their request straight to `query`.

## Entry points

| Path | Runs in | Contents |
| --- | --- | --- |
| `@lithent/router` | browser, server | routers, `RouterProvider`, `Outlet`, `Link`, `NavLink`, `ScrollRestoration`, hooks, `redirect`, `data` |
| `@lithent/router/server` | server | `createStaticHandler`, `StaticRouterProvider`, `serializeHydrationData`, `routeAssets` |
| `@lithent/router/routes` | Node (build) | `route`, `index`, `layout`, `prefix` |
| `@lithent/router/fs-routes` | Node (build) | `flatRoutes()` |
| `@lithent/router/vite` | Node (build) | the Vite plugin (needs `vite` 8) |
| `@lithent/router/node` | Node server | `toRequest`, `sendResponse` for Express, Fastify, Koa, `node:http` |
| `@lithent/router/virtual` | types | `/// <reference types="@lithent/router/virtual" />` types `virtual:lithent-router/routes` |

Design notes and the differences from React Router are in
[docs/router](https://github.com/superlucky84/lithent/tree/main/docs/router).

## License

MIT
