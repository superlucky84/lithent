# @lithent/router

Nested routes, data loaders and code splitting for [lithent](https://github.com/superlucky84/lithent),
modeled on React Router's data and framework modes. It works on both cores
(`lithent` and `lithent-concurrent`) and with server rendering.

```bash
npm install @lithent/router lithent
```

Guides: [Router](https://superlucky84.github.io/lithent/#/guide/router) ·
[Routes from files](https://superlucky84.github.io/lithent/#/guide/router-files) ·
[Server rendering](https://superlucky84.github.io/lithent/#/guide/router-ssr).
The `create-lithent` templates use it: basic in data mode, express in
framework mode with SSR.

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

Route components get `loaderData`, `actionData`, `params`, `matches` and `search` as props. A
route's `ErrorBoundary` draws loader errors, action errors, `validateSearch` errors and errors
thrown while the route renders (clearing automatically on navigation via `lithent/helper`'s `<ErrorBoundary resetKeys>`). A root route that draws the whole document puts
`<html>` in a `Layout` export, as in React Router: its component, error view and
fallback are drawn inside it, so the document stays when one replaces another.

## Actions and forms

Route objects and route modules can export `action({ params, request })` (and
`clientAction({ params, request, serverAction })`) to handle non-GET submissions
(`POST`, `PUT`, `PATCH`, `DELETE`):

```tsx
import { mount } from 'lithent';
import { Form, redirect, useActionData, useNavigation } from '@lithent/router';
import type { ActionFunctionArgs, RouteProps } from '@lithent/router';

export const action = async ({ request }: ActionFunctionArgs) => {
  const formData = await request.formData();
  const title = String(formData.get('title') || '').trim();
  if (!title) return { error: 'Title is required' };
  await saveItem(title);
  return redirect('/items');
};

export default mount<RouteProps<never, never, typeof action>>(() => {
  const nav = useNavigation();
  const latest = useActionData<{ error?: string }>();
  return ({ actionData }) => (
    <Form method="post">
      <input name="title" />
      <button disabled={nav.value.state === 'submitting'}>Save</button>
      {(actionData?.error || latest.value?.error) && (
        <p>{actionData?.error || latest.value?.error}</p>
      )}
    </Form>
  );
});
```

- `<Form>` renders a real `<form>` for progressive enhancement and intercepts
  submissions in the browser. GET forms serialize into query params; non-GET
  forms run the matched route's `action` (disambiguating index vs layout routes
  with `?index`), clear `staleTime` caches, and revalidate active loaders.
- Use `useSubmit()` (or `submit(router, target, options)` outside components)
  for programmatic submissions, and `useActionData(routeId?)` or
  `props.actionData` to read non-redirecting action results.
- `useNavigation().value` exposes `state: 'submitting'` (with `formMethod`,
  `formAction`, `formEncType`, `formData`) while the action runs, transitioning
  to `'loading'` while loaders revalidate.
- `createStaticHandler().query(request)` handles both full-document SSR POST
  requests (running `action` then GET `loader`s, preserving `actionData` for
  hydration) and `?_data=` JSON action requests.
- Apps that do not import `<Form>`, `useSubmit`, `useActionData`, or `submit`
  tree-shake the submission engine out completely.

## Non-navigation mutations and loads (`useFetcher`)

Use `useFetcher<T>({ key? })` to submit mutations or load route data **without**
changing the browser URL (e.g. like buttons, inline edits, cart controls, or
combobox search):

```tsx
import { mount } from 'lithent';
import { useFetcher, useFetchers } from '@lithent/router';

const LikeButton = mount<{ id: string }>((_renew, props) => {
  const fetcher = useFetcher<{ likes: number }>();
  return () => (
    <fetcher.Form method="post" action={`/items/${props.id}/like`}>
      <button type="submit" disabled={fetcher.state !== 'idle'}>
        {fetcher.state !== 'idle'
          ? 'Saving…'
          : `Like (${fetcher.data?.likes ?? 0})`}
      </button>
    </fetcher.Form>
  );
});
```

- Call `useFetcher()` once in setup; live getters (`fetcher.state`,
  `fetcher.data`, `fetcher.formMethod`, `fetcher.formAction`,
  `fetcher.formEncType`, `fetcher.formData`) stay reactive across renders, and
  `<fetcher.Form>` keeps its DOM element identity.
- Multiple independent fetchers run concurrently without aborting each other.
  Pass `{ key: 'cart' }` to share state and in-flight work across components.
- `fetcher.load(href)` and GET `fetcher.submit(...)` run target route loaders
  without navigating; non-GET mutations invalidate `staleTime` caches and
  revalidate active route loaders on completion.
- `useFetchers()` returns `{ value: FetcherSnapshot[] }` for all active fetchers
  (useful for global indicators or optimistic UI). Bound `useFetcher` /
  `useFetchers` are also exposed on `createRouterHooks(router)`.
- Apps that do not import `useFetcher` or `useFetchers` pay **0B** (tree-shaken).

## Head tags (`meta` and `links`)

Route modules can export `meta({ data, params, location, matches, error })` and
`links()`. Place `<Meta />` and `<Links />` inside your root `Layout`'s
`<head>` — both server rendering and client navigations update `<head>` through
normal rendering. The deepest matched route with `meta` wins; `links` merges
from root to leaf and deduplicates identical tags.

## Framework mode & server-only loaders and actions

```ts
// vite.config.ts
import lithentRouter from '@lithent/router/vite';
export default { plugins: [lithentRouter({ serverLoaders: true })] }; // app directory: src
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
server. `flatRoutes()` follows React Router's flat routes convention. It also
adds `@lithent/router` and `lithent` to Vite's `ssr.noExternal` and Vitest's
`test.server.deps.inline` so apps aliasing `lithent` to `lithent-concurrent`
share one core across `@lithent/router`, `lithent/ssr`, `lithent/helper`, and
`lithent/test`.

With `serverLoaders: true` (opt-in; defaults to `false` for 0.1.0 compatibility):

- `loader`, `action`, `middleware`, `headers`, and their server-only imports are stripped from client
  route chunks and run only on the server.
- Client navigations batch server loaders into a single `?_data=` GET request,
  and server actions submit via `?_data=` POST/PUT/PATCH/DELETE — both answered
  automatically by `createStaticHandler().query(request)`.
- Export `clientLoader({ params, request, serverLoader, search })` (with
  optional `clientLoader.hydrate = true`) and
  `clientAction({ params, request, serverAction })` for browser-side logic.

## Resource routes and document headers

Use a route module without a default component for a download or API. Register
it like any other route in `routes.ts` or use `flatRoutes()`. Enable
`serverLoaders: true` for server-only code. In this mode, use named re-exports
such as `export { loader } from './report.server'`. Explicit namespaces such as
`export * as helpers from './helpers'` expose the entire namespace to the
client unless its exported name is server-only. The client build rejects bare
`export *` in route modules because it cannot identify server-only exports.

```ts
// src/routes/report.ts
export function loader() {
  return new Response('name,total\nAda,42\n', {
    headers: {
      'Content-Type': 'text/csv',
      'Content-Disposition': 'attachment; filename="report.csv"',
    },
  });
}

export function action() {
  return Response.json({ accepted: true }, { status: 202 });
}
```

Pass a `Response` returned by `handler.query(request)` straight to the server
adapter. On GET or HEAD, a leaf loader can return a `Response` to bypass
rendering. A componentless resource skips parent page loaders. On a page
route, a parent loader error takes precedence over the leaf response.

For other methods, the action can return a `Response` directly. For page data,
return an ordinary value or `data(value, init)`. A loader that returns JSON
during revalidation after a POST supplies page data and preserves the action
status and cookies. Thrown errors use the nearest error boundary. Redirects
and `?_data=` requests keep their existing behavior.

Use `reloadDocument` for native requests so the browser can handle the
response. Native forms support GET and POST. For PUT, PATCH or DELETE, use
the router's client-side form or send a `fetch` request.

```tsx
<Link to="/report" reloadDocument>Download CSV</Link>
<Form action="/report" method="post" reloadDocument>
  <button type="submit">Request report</button>
</Form>
```

On a page route, return headers with `data()` and optionally export `headers`
to select the document headers at each level.

```ts
import { data } from '@lithent/router';
import type { Route } from './+types/posts';

export function loader() {
  return data({ posts: [] }, { headers: { ETag: '"posts-v1"' } });
}

export function headers({ parentHeaders, loaderHeaders }: Route.HeadersArgs) {
  const result = new Headers(parentHeaders);
  const etag = loaderHeaders.get('ETag');
  if (etag) result.set('ETag', etag);
  return result;
}
```

The router walks from the root to the rendered leaf or error boundary.
By default it overlays loader, action, then error headers on the parent.
The default merge skips `Content-Type`, `Content-Length` and `Content-Encoding`
because the server renders a new HTML body.

A `headers` function receives four `Headers` objects (`loaderHeaders`,
`actionHeaders`, `errorHeaders`, `parentHeaders`) and returns a `HeadersInit`.
It chooses which fields to keep, including fields from `errorHeaders` on
error pages. Available ancestor functions also run for unmatched URLs and
lazy route failures. Cookies pass through separately, including cookies set by
a completed action below the error boundary. Middleware can modify the result
after `await next()`. Send the final `context.headers` with the rendered document.

## Route type generation (`+types`)

`@lithent/router/vite` automatically generates per-route type definitions under
`.lithent-router/types/<route-dir>/+types/<file>.d.ts` from `routes.ts` /
`flatRoutes()` on dev start, route add/remove/rename, and build (pass
`typegen: false` to disable, or `typegen: { outDir }` to customize).

Configure `rootDirs` and `include` in `tsconfig.json` (and add `.lithent-router`
to `.gitignore`):

```json
{
  "include": ["src/**/*", ".lithent-router/types/**/*"],
  "compilerOptions": {
    "rootDirs": [".", "./.lithent-router/types"]
  }
}
```

The generated `+register.d.ts` in the output directory also types `href()`
with all route patterns. Pass its result to `Link`, `navigate`, or `redirect`.
For an app with these routes, the following calls build encoded paths.

```ts
import { href } from '@lithent/router';

href('/posts/:slug', { slug: 'a/b' }); // /posts/a%2Fb
href('/posts/:slug', { slug: 'a%2Fb' }); // /posts/a%252Fb
href('/:lang?/about'); // /about
href('/files/*', { '*': 'a b/c' }); // /files/a%20b/c
href('/files/*', { '*': 'a//b/' }); // /files/a//b/
```

Unknown patterns and missing required parameters fail type checking. In data
mode without generated types, `href` accepts a string pattern and an optional
parameter map. Missing required values and dot segments (`.`, `..`) throw at
runtime. Existing string destinations still work.

Then import `Route` directly in each route module:

```tsx
import { mount } from 'lithent';
import type { Route } from './+types/$category.$slug';

export async function loader({ params, search }: Route.LoaderArgs) {
  return { title: `${params.category}/${params.slug}` };
}

export function meta({ data, matches }: Route.MetaArgs) {
  return [{ title: `${data.title} · ${matches[0].data.siteName}` }];
}

export default mount<Route.ComponentProps>((_renew, props) => () => (
  <h1>{props.loaderData.title}</h1>
));
```

Generated namespaces provide `Route.LoaderArgs`, `Route.ClientLoaderArgs`,
`Route.ActionArgs`, `Route.ClientActionArgs`, `Route.HeadersArgs`, `Route.MiddlewareArgs`,
`Route.ClientMiddlewareArgs`, `Route.ShouldRevalidateFunctionArgs`,
`Route.ComponentProps`, `Route.ErrorBoundaryProps`, and `Route.MetaArgs` with
typed `params`, `search`, `loaderData`, `actionData`, and parent `matches` —
with **0B** runtime overhead.

For CI `tsc --noEmit` without starting Vite, run the CLI:

```bash
npx lithent-router typegen
# optional flags: --root <dir> --app-dir <dir> --out-dir <dir>
```

## Search schema, loader cache & intent preload

- **Search schema**: export `validateSearch` (a plain function or any Standard
  Schema v1 validator such as Zod or Valibot). Validated search params are
  passed to `loader`/`clientLoader` as `search`, to route components as
  `props.search`, and to other components via `useRouteSearch(id)`.
- **Loader cache**: set `staleTime` (ms) on `createBrowserRouter` or per route
  to reuse fresh loader data across navigations. Call
  `router.invalidate(routeId?)` to clear cached entries and revalidate.
- **Intent preload**: call `router.preloadRoute(to)` or pass
  `preload="intent" | "render" | "none"` on `<Link>`/`<NavLink>` (or
  `defaultPreload` / `preloadDelay` on router options) to preload lazy route
  chunks and warm cached loaders on hover/focus.

## Navigation controls (`shouldRevalidate` & `useBlocker`)

- **`shouldRevalidate(args)`**: export `shouldRevalidate` on a route module (or
  `RouteObject`) to opt out of (`false`) or force (`true`, bypassing
  `staleTime`) loader revalidation on query changes, child param changes, or
  post-action/fetcher reloads. Explicit `router.invalidate()` always revalidates.
- **`useBlocker(shouldBlock)`**: pass a boolean or predicate
  `({ currentLocation, nextLocation, historyAction }) => boolean` to intercept
  `<Link>`, `navigate()`, GET `<Form>`, and browser back/forward (`POP`)
  transitions. Read `blocker.state` (`'unblocked' | 'blocked' | 'proceeding'`)
  and `blocker.location`, then call `blocker.proceed()` or `blocker.reset()`
  (restoring history cleanly on blocked `POP`).

## Route middleware & typed `context`

```ts
import { createContext, redirect } from '@lithent/router';
import type { MiddlewareFunction } from '@lithent/router';

const userContext = createContext<{ id: string }>();

export const middleware: MiddlewareFunction[] = [
  async ({ request, context }, next) => {
    const user = await readSession(request);
    if (!user) return redirect('/login');
    context.set(userContext, user);
    const res = await next();
    res.headers.set('X-User', user.id);
    return res;
  },
];

export const loader = ({ context }) => ({ user: context.get(userContext) });
```

- Server `middleware` runs parent → child in `createStaticHandler().query()`,
  sharing a fresh `RouterContextProvider` per request and propagating response
  headers onto `context.headers` and `?_data=` responses. With
  `serverLoaders: true`, server `middleware` is stripped from client bundles
  (note: on client navigations, server `middleware` runs when a `?_data=`
  request is made for a matched server `loader`/`action`; use
  `clientMiddleware` for purely client-side guards).
- Browser `clientMiddleware` runs parent → child on client navigations, `<Form>`
  submissions, and `useFetcher` calls.

## Static prerendering (SSG), View Transitions & Hash History

- **Static prerendering (SSG)**: enable `prerender` in `lithentRouter()`
  (`prerender: true` for all static routes, `prerender: ['/', '/posts/1']`, or
  `prerender: async () => [...]`) to emit `<path>/index.html` (with serialized
  `window.__lithentRouterState` hydration data) and `<path>/index.data.json`
  during production builds, or call `prerenderRoutes()` programmatically from
  `@lithent/router/vite`.
- **View Transitions**: pass `viewTransition` on `<Link>`, `<NavLink>`, `<Form>`,
  `navigate()`, or `submit()` to wrap the DOM commit in
  `document.startViewTransition` (gracefully degrading when unsupported), and
  read transition state with `useViewTransitionState(to)`.
- **Hash History**: use `createHashRouter(routes)` / `createHashHistory()` for
  `#/path` routing on static hosts or embedded apps without server URL rewrites.

## Multiple routers on one page

```tsx
const widgetRouter = createMemoryRouter(widgetRoutes);
const { useLocation, useNavigate } = createRouterHooks(widgetRouter);

render(<RouterProvider router={widgetRouter} isolated />, widgetHost);
```

Pass `isolated` on a secondary `<RouterProvider>` so it coexists with the main
document's provider without conflict, and read from it with
`createRouterHooks(widgetRouter)`.

## Server rendering

```tsx
import {
  createStaticHandler,
  StaticRouterProvider,
  serializeHydrationData,
} from '@lithent/router/server';
import { renderToString } from 'lithent/ssr';

const context = await createStaticHandler(routes).query(request);
if (context instanceof Response) return context; // resource, redirect, middleware or ?_data= response
const html = renderToString(<StaticRouterProvider context={context} />);
const data = serializeHydrationData(context); // for createBrowserRouter's hydrationData
// respond with context.statusCode and context.headers, read after rendering
```

On a Node server (Express, Fastify, Koa, `node:http`), `@lithent/router/node`
turns its request into a `Request` and sends a `Response` back:

```ts
import { sendResponse, toRequest } from '@lithent/router/node';

app.use(async (req, res) => {
  const context = await handler.query(toRequest(req, res));
  if (context instanceof Response) return sendResponse(res, context);
  const html = renderToString(<StaticRouterProvider context={context} />);
  const headers = new Headers(context.headers);
  headers.set('content-type', 'text/html');
  await sendResponse(res, new Response(html, {
    status: context.statusCode,
    headers,
  }));
});
```

Servers built on `Request` and `Response` (Hono, Bun, Deno, Workers) pass
their request straight to `query`.

To emit hydration data, matched route `<link rel="modulepreload">` tags, and
the client entry `<script type="module">` declaratively from your root
`Layout`, render `<Scripts />` at the end of `<body>` and pass `entry`,
`manifest`, `assetsBase`, and/or a CSP `nonce` to `<StaticRouterProvider>`
(the `nonce` also propagates as the default for `<ScrollRestoration />` and can
be overridden per component). In the browser, `<Scripts />` returns `null` so
Lithent's `hydration()` preserves the server-rendered script tags without
warnings or re-execution, and tree-shakes to **0B** when unused.

## Differences from React Router

- Read functions (`useParams`, `useNavigation`, `useMatches`, …) are called
  once in a component's setup and return `{ value }`, read in render.
- There is no `useLoaderData` or `useRouteError`: route components get
  `loaderData` (and `actionData`) as props and error views get `error`; other
  components read loader data by id with `useRouteLoaderData(id)` and action
  results with `useActionData(routeId?)`. A component mounted later does not
  know its nearest route when it starts, so a function that depends on it could
  be wrong there.
- One non-isolated `RouterProvider` per document; a second one throws until the
  first is unmounted. Use `isolated` + `createRouterHooks(router)` for a
  secondary memory router on the same page.
- `navigate()` to the address on screen replaces the history entry.
- `flatRoutes()` takes only `.tsx .ts .jsx .js .md .mdx` files as routes.
- Not yet: `<Await>` and streaming SSR.

## Entry points

| Path                        | Runs in         | Contents                                                                                                                                                                                                                                                                                                                               |
| --------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@lithent/router`           | browser, server | routers (`createBrowserRouter`, `createMemoryRouter`, `createHashRouter`), `RouterProvider`, `Outlet`, `Link`, `NavLink`, `Form`, `submit`, `useFetcher`, `useFetchers`, `useBlocker`, `useViewTransitionState`, `createContext`, `RouterContextProvider`, `Meta`, `Links`, `ScrollRestoration`, `Scripts`, hooks, `createRouterHooks` |
| `@lithent/router/server`    | server          | `createStaticHandler`, `StaticRouterProvider`, `serializeHydrationData`, `routeAssets`                                                                                                                                                                                                                                                 |
| `@lithent/router/routes`    | Node (build)    | `route`, `index`, `layout`, `prefix`                                                                                                                                                                                                                                                                                                   |
| `@lithent/router/fs-routes` | Node (build)    | `flatRoutes()`                                                                                                                                                                                                                                                                                                                         |
| `@lithent/router/vite`      | Node (build)    | Vite plugin (`serverLoaders`, `typegen`, `prerender`), `+types` generator (`generateRouteTypes`, `runTypegen`), SSG (`prerenderRoutes`, `collectStaticPaths`), and `lithent-router typegen` CLI (needs `vite` 8)                                                                                                                       |
| `@lithent/router/node`      | Node server     | `toRequest`, `sendResponse` for Express, Fastify, Koa, `node:http`                                                                                                                                                                                                                                                                     |
| `@lithent/router/virtual`   | types           | `/// <reference types="@lithent/router/virtual" />` types `virtual:lithent-router/routes`                                                                                                                                                                                                                                              |

Design notes and the differences from React Router are in
[docs/router](https://github.com/superlucky84/lithent/tree/main/docs/router).

## License

MIT
