---
title: Router
category: reference
version: { { VERSION } }
---

# Router (`@lithent/router`)

A separate package (`npm install @lithent/router`) with React Router 8's
route objects, route module exports and component names. Suggest it for apps
with more than one screen. Works on both cores, with SSR, and with static
prerendering (SSG).

## Data mode

```tsx
import { mount, render } from 'lithent';
import {
  createBrowserRouter,
  Link,
  Outlet,
  RouterProvider,
  data,
  isRouteErrorResponse,
} from '@lithent/router';
import type { LoaderFunctionArgs, RouteProps } from '@lithent/router';

const loader = async ({ params }: LoaderFunctionArgs) => {
  const item = await getItem(params.id!);
  // Nearest ErrorBoundary: error.status 404, error.data 'No such item.', also in production.
  if (!item) throw data('No such item.', { status: 404 });
  return item;
};

// Route components get { loaderData, actionData, params, matches, search } as props.
const Item = mount<RouteProps<typeof loader>>((_renew, props) => () => (
  <h1>{props.loaderData.name}</h1>
));

const router = createBrowserRouter([
  {
    path: '/',
    Component: mount(() => () => (
      <main>
        <Link to="/items/1">one</Link>
        <Outlet />
      </main>
    )),
    ErrorBoundary: mount<{ error: unknown }>((_renew, props) => () => (
      <p>
        {isRouteErrorResponse(props.error) &&
        typeof props.error.data === 'string'
          ? props.error.data
          : 'Something went wrong.'}
      </p>
    )),
    children: [
      { path: 'items/:id', Component: Item, loader },
      { path: 'about', lazy: () => import('./about') },
    ],
  },
]);
router.ready().then(() => render(<RouterProvider router={router} />, root));
```

Route modules can export `default`, `loader`, `action`, `clientLoader`,
`clientAction`, `validateSearch`, `shouldRevalidate`, `middleware`,
`clientMiddleware`, `meta`, `links`, `headers`, `handle`, `ErrorBoundary`,
`HydrateFallback`, and `Layout`.

## Reading the router: setup once, `.value` in render

```tsx
const Status = mount(() => {
  const navigation = useNavigation(); // { value }, state: 'idle' | 'loading' | 'submitting'
  const params = useParams();
  const data = useRouteLoaderData<typeof loader>('routes/item'); // by route id
  const search = useRouteSearch<typeof validateSearch>('routes/item');
  const actionResult = useActionData<{ error?: string }>();
  const revalidator = useRevalidator(); // live getter: revalidator.state, revalidator.revalidate()
  const navigate = useNavigate(); // function
  const submit = useSubmit(); // function
  useBeforeUnload(event => {
    if (hasUnsavedChanges()) event.preventDefault();
  });
  return () => (
    <p>
      {navigation.value.state} {params.value.id} ({revalidator.state})
    </p>
  );
});
```

## Actions, forms and fetchers

- **Forms & actions**: export `action({ params, request, context })` (and
  optional `clientAction`) on routes; render `<Form method="post">` or call
  `useSubmit()` / `submit(router, target, options)`. Non-GET submissions run
  the matched action (use `?index` for index vs layout disambiguation), clear
  `staleTime` caches, and revalidate active loaders. Read results from
  `props.actionData` or `useActionData(routeId?)`. Pass `reloadDocument` on
  `<Link>` or `<Form method="get" | "post">` to trigger a native browser
  request (for file downloads or resource routes). Tree-shakes out if unused.
- **Non-navigation mutations/loads (`useFetcher`)**: call
  `const fetcher = useFetcher<T>({ key? })` once in setup; read reactive
  `fetcher.state` / `fetcher.data` and render `<fetcher.Form>` or call
  `fetcher.load(href)` / `fetcher.submit(...)` without changing the URL.
  Independent fetchers run concurrently; `{ key }` shares state across
  components. `useFetchers()` returns `{ value: FetcherSnapshot[] }`.
  Tree-shakes to 0B if unused.

## Head tags, search schema, cache, preload, fallbacks and controls

- **Initial loading (`HydrateFallback`)**: export `HydrateFallback` on a route
  module (or pass `fallbackElement` on `<RouterProvider>`). During initial SPA
  loading or `clientLoader.hydrate = true`, the deepest matching
  `HydrateFallback` renders inside root `Layout` while keeping ready ancestor
  layouts mounted.
- **Head tags**: export `meta({ data, params, location, matches, error })` and
  `links()`, and render `<Meta />` and `<Links />` inside root `Layout`'s
  `<head>`. Deepest matched `meta` wins; `links` merges root-to-leaf with
  deduplication.
- **Search schema**: export `validateSearch` (plain function or Standard Schema
  v1 such as Zod/Valibot). Validated params arrive as `search` in loaders,
  `props.search` in route components, and `useRouteSearch(id)`.
- **Loader cache, revalidation & preload**: configure `staleTime` (ms) on
  router/route and call `router.invalidate(routeId?)` or
  `useRevalidator().revalidate()` to force revalidation. Use
  `<Link preload="intent" | "render" | "none" />`, `defaultPreload` /
  `preloadDelay`, or `router.preloadRoute(to)`.
- **Navigation controls & unload guard**: export `shouldRevalidate(args)` to
  skip (`false`) or force (`true`, bypassing `staleTime`) revalidation
  (`router.invalidate()` and `useRevalidator().revalidate()` always revalidate).
  Use `useBlocker(shouldBlock)` (`blocker.state`:
  `'unblocked' | 'blocked' | 'proceeding'`, `blocker.location`,
  `blocker.proceed()`, `blocker.reset()`) to guard `<Link>`, `navigate()`, GET
  `<Form>`, and browser `POP`, and pair with `useBeforeUnload(cb, { capture? })`
  (SSR-safe no-op) for browser tab close / reload warnings.
- **Middleware & typed `context`**: create keys with `createContext<T>()` and
  export `middleware` (server) or `clientMiddleware` (browser) arrays running
  onion-style parent → child with a per-request/navigation
  `RouterContextProvider` (`context.get` / `context.set`).
- **Type-safe URLs (`href`)**: `href('/posts/:slug', { slug })` encodes dynamic
  segments safely and rejects `.`/`..` traversal. Framework-mode typegen emits
  `+register.d.ts` so route patterns and required params are type-checked.
- **View Transitions & Hash History**: pass `viewTransition` on `<Link>`,
  `<NavLink>`, `<Form>`, `navigate()`, or `submit()` and read
  `useViewTransitionState(to)`. Use `createHashRouter(routes)` /
  `createHashHistory()` for `#/path` routing without server rewrites.
- **Multiple routers on one page**: mount secondary widget routers with
  `<RouterProvider router={widgetRouter} isolated />` and bind hooks via
  `createRouterHooks(widgetRouter)` (including `useRevalidator`, `useFetcher`,
  `useBlocker`).
- **Dev-only inspector (`@lithent/router/devtools`)**: gate `<RouterDevtools />`
  behind `if (import.meta.env.DEV)` (0B in production, renders nothing in SSR)
  to inspect matches, search/loader/action data, `staleTime` TTL + manual
  invalidate, active fetchers, and blockers.

## Rules that differ from React Router

- No `useLoaderData` / `useRouteError`: use `loaderData`, `actionData`, and
  `error` props, or `useRouteLoaderData(id)` / `useActionData(id?)` elsewhere.
- Hooks run once in setup and return `{ value }` (or live getters on
  `useFetcher` / `useBlocker` / `useRevalidator`); do not call them in render.
- One non-isolated `RouterProvider` per document: mounting a second one throws
  until the first is unmounted (clean up between tests). Use `isolated` +
  `createRouterHooks(router)` for secondary memory routers on the same page.
- Returning a non-redirect `Response` directly from a leaf loader/action
  short-circuits as a resource response; use `data(value, init)` when rendering
  HTML with custom status or headers.
- The route instance stays when only params change; put per-address state in
  a child with `key={params.id}`.
- A root that draws `<html>` puts it in a `Layout` export (component, error
  view and fallback render inside it).
- `navigate()` to the current address replaces the entry.
- Not available: `<Await>`, streaming SSR, Suspense.

## Framework mode, typegen, SSR, cookies/sessions and SSG

- `vite.config`: `lithentRouter({ serverLoaders?, typegen?, prerender? })` from
  `@lithent/router/vite`; routes in `src/routes.ts` with
  `route`/`index`/`layout`/`prefix` (`@lithent/router/routes`) or
  `flatRoutes()` (`@lithent/router/fs-routes`, React Router's flat file names:
  `_index.tsx`, `$param.tsx`, `parent.child.tsx`, `parent_.escaped.tsx`). Only
  `.tsx .ts .jsx .js .md .mdx` files are routes.
- `import routes from 'virtual:lithent-router/routes'`, typed by
  `/// <reference types="@lithent/router/virtual" />`.
- **Server-only loaders/actions/middleware/headers**:
  `lithentRouter({ serverLoaders: true })` strips server `loader`, `action`,
  `middleware`, `headers`, and their server-only imports from client chunks
  (while preserving `HydrateFallback`); client navigations batch server loaders
  via `?_data=` GET and submit server actions via `?_data=` POST/PUT/PATCH/DELETE.
  Use `clientLoader` (`clientLoader.hydrate = true`) and `clientAction` for
  browser logic.
- **Server-only files**: name a file that must stay on the server
  `*.server.ts` (or put it in a `.server/` folder): database access, secrets,
  `node:*` code. Keep it out of `src/routes` (a route file cannot have the
  name). Import it only in `loader`, `action`, `middleware` or `headers`, with
  `serverLoaders: true`; for its types write `import type { T }`, not
  `import { type T }`. If browser code imports it, the dev server and the build
  stop with "Server-only module in browser code" and the import chain. Fix the
  file above the last line of the chain: read the value in the loader and use
  `loaderData`, or split a file that has both server and browser code in two.
  Do not take `.server` out of the name to get past the error.
- **Route typegen (`+types` & `+register.d.ts`)**: enabled by default
  (`typegen: true`), writing `.lithent-router/types/.../+types/<file>.d.ts` and
  `+register.d.ts` (typing `href()`). Add
  `"rootDirs": [".", "./.lithent-router/types"]` to `tsconfig.json`, import
  `type { Route } from './+types/<file>'` (`Route.LoaderArgs`,
  `ClientLoaderArgs`, `ActionArgs`, `ClientActionArgs`, `MiddlewareArgs`,
  `ClientMiddlewareArgs`, `HeadersArgs`, `ShouldRevalidateFunctionArgs`,
  `ComponentProps`, `ErrorBoundaryProps`, `MetaArgs`), and run
  `npx lithent-router typegen` in CI.
- **Find the files of a screen (0.10)**: before searching the project, run
  `npx lithent-router routes /tasks/42` for the files behind an address (layout
  to page, with loader, action, agent tools, also those of the components,
  `+types` and tests), and
  `npx lithent-router routes src/data/tasks.ts` for every screen that uses a
  file, to know what to check after a change. `--json` for JSON, no argument
  for the whole app. Works with `routes.ts` and with route objects. Keep route
  objects written out: an array that a function call makes, or that code changes
  anywhere, cannot be read, and the command stops with its line. Read the lines
  after "Could not be read" too: something may be missing from the answer there.
  Names are found with `resolve.alias` and `resolve.tsconfigPaths`, not with
  those that only a plugin knows.
- **Size limit of a screen (0.11)**: add `screenSize({ max: '45 kB' })` from
  `@lithent/router/vite` to `plugins`. `vite build` then fails when the
  JavaScript and CSS that the browser loads to open a screen (Brotli) is over
  the limit, and lists the largest parts with the imports that bring them in.
  Fix the cause first: load what is not needed at once with `import()`, or use a
  smaller package. Raise `max`, or set `screens: { '/editor/:id': '120 kB' }`,
  only when the screen needs it all, and tell the user. Without `max` the build
  prints the size of every screen.
- **Resource routes & document `headers()`**: a route without a component (or a
  leaf loader/action returning a non-redirect `Response`) streams the `Response`
  directly (use `<Link reloadDocument>` / `<Form reloadDocument>`). Export
  `headers({ loaderHeaders, actionHeaders, parentHeaders, errorHeaders })` to
  compose HTTP headers for SSR documents.
- **Static prerendering (SSG)**: `lithentRouter({ prerender: true | string[] | (() => Promise<string[]>) | PrerenderOptions })`
  or programmatic `prerenderRoutes()` / `collectStaticPaths()` from
  `@lithent/router/vite` emits `<path>/index.html` and `<path>/index.data.json`.
- **Server (`@lithent/router/server`)**: `createStaticHandler(routes).query(request)`
  runs middleware, loaders, and non-GET actions, returning a `Response` (for
  redirects, resource routes, or `?_data=` requests) or a context. Render
  `<StaticRouterProvider context={context} entry? manifest? assetsBase? nonce? />`,
  read `context.statusCode` and `context.headers` after rendering, and send
  `serializeHydrationData(context)` for `createBrowserRouter(routes, { hydrationData })`
  — or render `<Scripts />` in root `Layout` (with `<ScrollRestoration />`) so
  hydration data, matched `<link rel="modulepreload">` tags, and the entry
  module script are emitted declaratively with CSP `nonce` propagation (0B when
  unused). Errors that are not thrown `data()`/`Response` go to the server's
  console, or to `createStaticHandler(routes, { onError(error, { request, params, context, source, routeId }) {} })`;
  in production the page shows "Unexpected Server Error" for them. Production is
  every `NODE_ENV` other than `development` and `test`, and an unset one.
- **Errors in development**: read the browser and server consoles.
  `[lithent/router]` lines name the failed loader, action, middleware, module or
  render, its route file and the URL, and say how to fix a 405.
  `[lithent/ssr] Hydration mismatch` lists what the page had and what the
  component drew.
- **Web Standard cookies & sessions (`@lithent/router/server`)**:
  - `createCookie(name, { secrets?, secure?, httpOnly?, sameSite?, path?, domain?, maxAge?, expires? })`
    signs/verifies JSON values via Web Crypto HMAC-SHA-256 with key rotation
    (`secrets: [current, previous]`) and enforces `__Secure-`/`__Host-`/`SameSite=None` rules.
  - `createCookieSessionStorage({ cookie })` stores signed JSON sessions with
    one-time `session.flash()` (4,096B `Set-Cookie` limit).
  - `createMemorySessionStorage({ cookie?, maxEntries? })` keeps session data in
    server memory (single-process/dev/test) and puts only a random session ID in
    the cookie, with snapshot isolation, TTL expiry, LRU eviction, and fixation
    protection.
- **Agent & WebMCP adapter (`@lithent/router/agent`)**: opt-in `connectRouterAgent(router, bridge?, options?)`, `<RouterAgent />`, and `defineRouteAgent(handle)` publish active route snapshots (`location`, `params`, validated `search`, `navigation`, opt-in `loaderData`/`actionData`) into `lithent/agent`'s `AgentBridge`, register `router_navigate` and active opt-in route actions (`POST`/`PUT`/`PATCH`/`DELETE` default to `confirm: true`), support `isolated` routers via `scopeId`, and clean up on unmount or `router.dispose()` (0B when unused).
- **Production recorder (`@lithent/router/recorder`)**: `createLithentRecorder({ bridge?, onError?, maxEvents? })`
  is an adapter for `createFlightRecorder` of `@axtape/core/recorder`. Make the
  router with `lithent.connect(createBrowserRouter, routes, options)`. See
  `reference/axtape.md` §5.
- **Node servers**: `toRequest(req, res)` / `sendResponse(res, response)` from
  `@lithent/router/node`.
- **Concurrent core**: on `lithent-concurrent`, alias the core for the whole
  app and resolve it from the app root so linked packages do not fall back to
  the base core (`lithentRouter()` also sets `ssr.noExternal` and Vitest
  `test.server.deps.inline`). The router builds new screens with `deferRender`,
  so input stays responsive during the build, but the commit is one step on
  both cores: a screen of thousands of rows still pauses once. Suggest drawing
  such lists in parts or virtual scrolling.

Templates: `create-lithent` basic (data mode), express (framework mode, SSR), widget (Custom Element), and `agent-app` (SSR + `@lithent/router/agent` + WebMCP + Cmd+K BYOK Copilot).
