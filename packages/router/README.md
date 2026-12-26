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

### Errors and messages for the visitor

What a loader, an action or a middleware throws on purpose is an answer: the
nearest `ErrorBoundary` gets its status and its text, in production too.

```tsx
export const loader = async ({ params }: LoaderFunctionArgs) => {
  const task = await getTask(params.id!);
  if (task.archived) throw data('This task is archived.', { status: 410 });
  return task;
};

export const ErrorBoundary = mount<RouteErrorBoundaryProps>(
  (_renew, { error }) =>
    () => (
      <p>
        {isRouteErrorResponse(error) && typeof error.data === 'string'
          ? error.data // from throw data('…') or throw new Response('…')
          : 'Something went wrong.'}
      </p>
    )
);
```

Any other error is unexpected. The visitor also gets the error view, but its
message may hold what is not for them, so what the server sends in production
says "Unexpected Server Error" instead. A server is in production unless its
`NODE_ENV` is `development` or `test`. The error itself is in the server's log
(see [Server rendering](#server-rendering)). `error.data` is text only when the
app put it there: for an address without a route it is an `Error`.

In development the console names what failed, its route file and the URL, for
navigations, submissions, fetchers and components. It also explains a form whose
route has no `action`, and `useFetcher()` or `useBlocker()` called in the
function that draws. None of this is in a production build.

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

### Server-only files

Put `.server` before the extension of a file that must stay on the server
(`src/data/tasks.server.ts`), or put it in a folder named `.server`. The names
are React Router's, for code and JSON files. Loaders, actions, middleware and headers may import such a
file. When browser code imports one, the dev server shows an error and the
build fails, with the way from the route to the file:

```
Server-only module in browser code: src/data/tasks.server.ts

  src/routes/tasks.$id.tsx  (/tasks/:id)
  -> src/label.ts
  -> src/data/tasks.server.ts
```

The check is part of `lithentRouter()` and covers workers too. Without
`serverLoaders: true` the loaders run in the browser as well, so they cannot
import these files either.

- **Types**: write `import type { Task } from '../data/tasks.server'`. With
  TypeScript's `verbatimModuleSyntax`, `import { type Task }` keeps the import,
  and the check stops at it.
- **Mixed files**: a file with a function for the loader and one for the page
  stops too when it imports a server-only file, even if a build would drop the
  unused half: the dev server sends all of it. Split it in two. The same goes
  for an `index.ts` that re-exports both.
- **Route files** cannot have such a name, as in React Router, because the
  browser gets every route file. Keep data files out of `src/routes`. For the
  URL `/reports/server`, name the file `reports.[server].tsx`.
- **Not checked**: packages in `node_modules` (a linked workspace package is),
  stylesheets and pictures, files read with `?raw` or `?url`, and tests under
  Vitest.

A build also names the route when browser code imports a Node module such as
`node:fs`. That stays a warning, because code that never calls it in the browser
works.

### Initial loading UI

Export `HydrateFallback` from a route module or set it on a route object.
During the first SPA load or a `clientLoader.hydrate = true` refresh, the
deepest matching fallback wins. The root `Layout` stays around it. Ready
parents above the fallback and the first pending loader keep their UI.
On the initial SPA load, a pending `clientMiddleware` also holds back the
page. Relative links in a fallback resolve from the route that declares it.

```tsx
import { mount } from 'lithent';

export const HydrateFallback = mount(() => () => <p>Loading the report…</p>);
```

When no route supplies a fallback, `<RouterProvider router={router}
fallbackElement={<p>Loading…</p>} />` fills the pending outlet. Without
either, the outlet stays empty. A lazy module can replace that placeholder
as soon as the initial modules load. Subsequent navigation and revalidation
keep the current screen. Mount the provider while the initial request is
pending to see the fallback. Apps that wait for `router.ready()` before
mounting keep their existing HTML until the data is ready.

## Resource routes and document headers

Use a route module without a default component for a download or API. Register
it like any other route in `routes.ts` or use `flatRoutes()`. Enable
`serverLoaders: true` for server-only code. In this mode, use named re-exports
such as `export { loader } from '../data/report.server'`. Explicit namespaces such as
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

## The files behind a screen (`lithent-router routes`)

`lithent-router routes` answers two questions from the source files, for you and
for an AI agent: which files make this screen, and which screens use this file.

```bash
npx lithent-router routes /tasks/42          # an address, or a whole URL
npx lithent-router routes src/data/tasks.ts  # a file
npx lithent-router routes                    # every route of the app
```

An address gives its files from the layout to the page, with what the route
takes from each one, the agent tools that it and its components register, its
`+types` file and the tests that import it:

```text
/tasks/:id  (id = 42)  from src/routes.ts

/
  src/root.tsx
    provides  Component, Layout, ErrorBoundary, meta
    types     .lithent-router/types/src/+types/root.d.ts

/tasks/:id
  src/routes/tasks.$id.tsx
    provides  Component, loader, action, handle, meta
    tools     set_task_status, delete_task
    types     .lithent-router/types/src/routes/+types/tasks.$id.d.ts
```

A tool of a component is shown with its file, such as
`tools  add_comment  (src/components/Comments.tsx)`.

A file gives every screen that uses it, also through other files, and its tests:
what to check after a change.

```text
src/data/tasks.server.ts

Screens that use it, from src/routes.ts
  through src/routes/tasks.$id.tsx
    /tasks/:id
  through src/routes/_index.tsx
    /

No test imports it.
```

- `--json` prints the same answer as JSON, and nothing else, on stdout. The MCP
  server of `@lithent/lithent-vite` gives it as the tool `lithent_get_routes`.
- It works with `routes.ts` and with route objects that the app gives to
  `createBrowserRouter()` or another router itself. Your code does not run, only
  the Vite config and `routes.ts`. Route objects are read from the source, so
  they must be written out: an array that a function call makes, or that your
  code changes anywhere, stops the command with its file and line. A router in a
  test or a story (`*.test.*`, `*.stories.*`) is not a part of the app.
- Imports are found with the `resolve.alias` and `resolve.tsconfigPaths` of your
  Vite config. A name that only a plugin knows, such as one of
  `vite-tsconfig-paths`, is not followed.
- When something could not be followed, for example `import()` of a computed
  name, the answer says so at the end, with the line. Files in `public` are used
  by their address, which is not looked for.
- A test counts when it imports the file. A browser test that opens the page by
  its address does not import it.
- It finds the app from any folder in it. Flags: `--root <dir>`,
  `--config <file>`, `--app-dir <dir>`.

In a build script or a plugin, `describeRoutes({ config, target })` from
`@lithent/router/vite` returns the same object.

## A size limit for every screen (`screenSize()`)

One heavy import can double what the browser loads for a page. `screenSize()`
adds up the JavaScript and CSS of every screen in each `vite build`, and stops
the build when one is over your limit.

```ts
// vite.config.ts
import lithentRouter, { screenSize } from '@lithent/router/vite';

export default defineConfig({
  plugins: [lithentRouter(), screenSize({ max: '45 kB' })],
});
```

The size of a screen is what the browser loads to open it by its address: the
start of the app, the layouts, the page and what they import, compressed with
Brotli. Over the limit, no file is written and the build says what is heavy, and
which import brings it in:

```text
1 of 2 screens over the limit. To open a screen the browser loads this much JavaScript and CSS (Brotli):
  55.25 kB  limit 45.00 kB  /tasks/:id

The largest parts of /tasks/:id, each compressed alone:
  21.78 kB  lodash                    src/routes/tasks.$id.tsx → src/lib/label.ts → lodash
  14.33 kB  @lithent/router           src/routes/tasks.$id.tsx → @lithent/router
   8.17 kB  lithent                   src/routes/tasks.$id.tsx → lithent
   4.63 kB  assets/root-CzUIG3NV.css  from src/main.css
   2.01 kB  src/agent/copilot.ts      src/root.tsx → src/components/CopilotPanel.tsx → src/agent/copilot.ts

Fix: load what a screen does not need at once with import(), or use a smaller package.
If it needs it all, raise `max`, or give one screen a limit of its own: screens: { '/tasks/:id': '56 kB' }.
```

- To choose a limit, start with `screenSize()`: without `max` the build prints
  the size of every screen and does not stop.
- `screens: { '/editor/:id': '120 kB' }` gives one screen its own limit. Write
  the address as `lithent-router routes` shows it. An address that is no screen
  is an error, so a limit does not stay behind when a route is renamed.
- A size is text such as `'45 kB'`, or a number of bytes. 1 kB is 1,000 bytes, as
  in the output of Vite.
- It works with `routes.ts` and with route objects that the app gives to
  `createBrowserRouter()` itself; for these leave out `lithentRouter()`. Routes
  that cannot be read from the code stop the build with their file and line.
- Not counted: code that an open screen loads with `import()`, web workers, a
  stylesheet that `links` loads by its URL, images, fonts, files in `public`, and
  what `@vitejs/plugin-legacy` adds for old browsers. A route without a
  component, such as a download, is no screen.
- An import that the build leaves out (`external`, or a URL of another site) has
  no size here. The build names it under the sizes.
- Give it only to the build of the app. A build that shares the config but starts
  no router, such as one of Storybook, stops, as it has no screen to measure.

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

## Optional route pipelines

Install `fp-pack@^0.25.0` to use `@lithent/router/fp`. Keep the usual named
route exports so route splitting and generated types continue to work.

```ts
import type { LoaderFunctionArgs } from '@lithent/router';
import { guardStatus, parseSearchStep } from '@lithent/router/fp';
import { pipeAsyncSideEffect, runPipeResult } from 'fp-pack';

export async function loader(args: LoaderFunctionArgs) {
  const result = await pipeAsyncSideEffect(
    args,
    guardStatus(c => c.request.method !== 'GET', 405),
    parseSearchStep(raw => ({
      query: typeof raw.q === 'string' ? raw.q : '',
    })),
    c => c.search.query
  );
  return runPipeResult(result);
}
```

Use `pipeWithDeps(pipeAsyncSideEffect)` when steps need injected services.
A true guard skips the remaining steps. At the route boundary,
`runPipeResult` returns the response from `guardRedirect(predicate, '/login')`
or throws the 4xx/5xx response from `guardStatus` for the error boundary.

`parseSearchStep` accepts a function or Standard Schema and replaces
`search` on a copy of the input. Repeated keys become arrays. Validation
errors produce a 400 without exposing their messages. Explicitly thrown
responses and errors on aborted requests propagate. If the route already
uses `validateSearch`, read the validated `args.search` directly.

### Optional SSR request pipeline

In the server entry you can opt into the experimental request runner.

```ts
import { createStaticHandler } from '@lithent/router/server';
import { requestPipeline } from '@lithent/router/fp';

const handler = createStaticHandler(routes, { pipeline: requestPipeline });
```

An unmatched URL or a failed lazy module ends the pipeline early. The normal
dispatcher still runs middleware, actions and parallel loaders. The default
handler works without installing fp-pack.

**Phase 3 decision D4** — Keep Stage A. Use top-level `loader`, `action`,
`middleware` and a default component. The client splitter removes server
exports and their exclusive imports, and type generation reads the named
exports. A single `definePage(pipe(...))` expression could capture server
dependencies inside the client component. Revisit Stage B once a constrained
syntax can identify and remove those steps and preserve inferred route types.

The [Live views example](examples/live-views/README.md) shows both a saved
sandboxed pipeline and its promotion to a reviewed SSR route.

## Router devtools

In a Vite client entry, load the inspector only in development. Here
`router` is the same instance you pass to `RouterProvider`.

```tsx
import { render } from 'lithent';

if (import.meta.env.DEV) {
  const { RouterDevtools } = await import('@lithent/router/devtools');
  const host = document.body.appendChild(document.createElement('div'));
  const unmount = render(<RouterDevtools router={router} />, host);
  import.meta.hot?.dispose(() => {
    unmount();
    host.remove();
  });
}
```

Inside a route, `<RouterDevtools />` finds its router automatically. Pass
`router` to select an isolated router explicitly. The inspector only runs
after mounting with `process.env.NODE_ENV` set to `development` or `test`.

Open **Router** to inspect the current matches, params, validated search,
loader data, action data and route boundary errors. Previews show dates,
error messages, map entries and set values. These snapshots can contain
sensitive values and stay in the browser. **Cache** shows remaining freshness for each URL. Clicking
**Invalidate** clears every cached URL for that route ID and revalidates
the active match. **Activity** shows navigation, fetchers and blockers.
Navigation updates on router events. The open Cache and Activity views also
refresh every 250 ms, so very short operations can pass between samples.
Large values are truncated independently so other fetchers and action
results stay visible. Closing the panel stops its subscription and timer.
If you dispose the router, unmount the inspector with its host. A closed
inspector checks for disposal the next time you try to open it.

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

### Refresh data and warn before leaving

Call `useRevalidator()` once in setup. Read `refresh.state` in the render
function to follow the latest refresh on the same router. A call to
`refresh.revalidate()` returns a promise and runs `router.invalidate()`,
including its override of `shouldRevalidate`. Ordinary navigation and direct
calls to `invalidate()` do not set this hook's state. When a new navigation
finishes, the indicator clears even if a cancelled loader has yet to settle.
The promise still follows the original `invalidate()` call.

For an `isolated` provider, use `createRouterHooks(router).useRevalidator()`
even inside its route components. A component that mounts after a lazy
route loads can otherwise read the document's main router or throw if
there is no main provider.

```tsx
import { mount } from 'lithent';
import { useBeforeUnload, useRevalidator } from '@lithent/router';

const EditorTools = mount<{ isDirty: () => boolean }>((_, props) => {
  const refresh = useRevalidator();
  useBeforeUnload(event => {
    if (props.isDirty()) event.preventDefault();
  });
  return () => (
    <button
      disabled={refresh.state === 'loading'}
      onClick={() => refresh.revalidate()}
    >
      Refresh
    </button>
  );
});
```

`useBeforeUnload(callback, { capture: true })` can listen in the capture
phase. Each mount owns its listener, even for a shared callback. Browsers decide whether to show
a warning. Listeners are removed on unmount. Use `useBlocker` for navigation within the app.

### Cookies on the server

```ts
import { createCookie } from '@lithent/router/server';

export function themeCookie(currentKey: string, previousKey: string) {
  return createCookie('theme', {
    secrets: [currentKey, previousKey],
    secure: true,
    httpOnly: true,
    maxAge: 86400,
  });
}
```

Pass the request's `Cookie` header to `await cookie.parse(header)` and
append the result of `await cookie.serialize(value)` as a separate
`Set-Cookie` header. The defaults are `Path=/` and `SameSite=Lax`.
Parsing returns `null` for a missing or invalid value. Values are JSON
and remain readable even when signed. Keep high-entropy secrets on the
server. The first secret signs new values and all listed keys can verify
them. Omit `secrets` only for data the client may freely change.
`SameSite=None` and names starting with `__Secure-` or `__Host-` require
`secure: true`. A `__Host-` cookie also requires `Path=/` and no domain.
Serialization checks the final attributes, including per-call overrides.

### Cookie sessions

Use `createCookieSessionStorage` in server code and create a fresh session
for each request. Pass a cookie instance or its name and options. Options
default to `__session` and `httpOnly: true`. Configure `secrets` to authenticate
the contents. Avoid storing confidential values in the cookie.

```ts
import { createCookieSessionStorage } from '@lithent/router/server';

export function createNoticeStore(secret: string) {
  const store = createCookieSessionStorage({
    cookie: { name: '__Host-notices', secure: true, secrets: [secret] },
  });
  return async (request: Request, message?: string) => {
    const session = await store.getSession(request.headers.get('Cookie'));
    const previous = session.get('notice');
    if (message) session.flash('notice', message);
    const headers = new Headers();
    headers.append('Set-Cookie', await store.commitSession(session));
    return { previous, headers };
  };
}
```

Use `set` for persistent values. `has` checks both kinds without consuming a
flash. The first `get` reads and removes a flash before falling back to the
persistent value on later reads. Commit after reading to persist removal.
`unset` clears both. To sign out, send the header returned by
`await store.destroySession(session)` with the same path and domain used at
commit. Clearing a browser cookie cannot revoke a previously copied value.
Headers exceeding 4,096 bytes, including attributes, are rejected.

### Memory sessions

Use `createMemorySessionStorage` in single-process servers, local development,
or tests when you want session data to stay on the server and store only a
random session ID in the browser cookie (avoiding the 4,096-byte cookie limit):

```ts
import { createMemorySessionStorage } from '@lithent/router/server';

const store = createMemorySessionStorage({
  cookie: {
    name: '__Host-sid',
    secure: true,
    secrets: [process.env.SESSION_SECRET!],
    maxAge: 3600,
  },
  maxEntries: 1000, // default; evicts expired entries first, then LRU
});
```

Each `getSession()` returns an isolated JSON snapshot so uncommitted edits never
leak across requests. Unknown or expired cookie IDs are rejected (preventing
session fixation) and receive a fresh random ID on `commitSession()`, exposed on
`session.id`. `destroySession(session)` deletes the server-side entry
immediately and returns an expired `Set-Cookie` header. In-memory sessions are
cleared on process restart and are not shared across multiple server instances.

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
- A `Response` that a server `middleware` returns in place of the page goes to
  the visitor as it is when they open the address. After a link, a form or a
  fetcher, its status and text reach the `ErrorBoundary`. To draw the
  `ErrorBoundary` in both cases, throw the `Response` or `data()`.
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

An error that the app did not throw on purpose is written to the console of the
server, once, with the route and the request. Pass `onError` to send it
elsewhere instead:

```ts
const handler = createStaticHandler(routes, {
  onError(error, { request, params, context, source, routeId }) {
    // source: 'loader' | 'action' | 'middleware' | 'validateSearch' | 'module' | 'render'
    Sentry.captureException(error, { tags: { source, routeId } });
  },
});
```

It is not called for `data()`, a `Response`, a redirect, a 404 or a 405, nor for
a request that the visitor left. `context.errors` holds the errors as they were
thrown; what `StaticRouterProvider` draws and `serializeHydrationData` sends has
their messages only outside production.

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

## Agent & WebMCP Integration (`@lithent/router/agent`)

Connect any `@lithent/router` instance to `lithent/agent` and browser WebMCP
(`document.modelContext`) without touching the core router bundle (0B when
unused):

```tsx
import { createBrowserRouter } from '@lithent/router';
import { connectRouterAgent, defineRouteAgent } from '@lithent/router/agent';
import { connectWebMCP, createAgentBridge } from 'lithent/agent';

export const handle = defineRouteAgent({
  title: 'Task Detail',
  exposeLoaderData: ['id', 'title', 'status'], // deny-by-default
  actions: [
    {
      name: 'delete_task',
      description: 'Delete the current task',
      method: 'DELETE', // requires confirm by default
    },
  ],
});

const bridge = createAgentBridge();
bridge.setConfirmHandler(ctx => window.confirm(`Run ${ctx.name}?`));

const conn = connectRouterAgent(router, bridge);
const stopMcp = connectWebMCP(bridge);
```

- `loaderData` and `actionData` stay hidden unless explicitly opted in via
  `handle.agent.exposeLoaderData` / `exposeActionData` or adapter options.
- Mutating methods (`POST`, `PUT`, `PATCH`, `DELETE`) default to `confirm: true`
  so unapproved destructive calls return `REJECTED`.
- Use `scopeId` (or a dedicated bridge) for `isolated` routers; calling
  `conn.dispose()`, unmounting `<RouterAgent />`, or calling `router.dispose()`
  cleans up all subscriptions, states, and tools.

## Handing a bug to an AI agent (`@lithent/router/axtape`)

While you develop, [`@axtape/core`](https://www.npmjs.com/package/@axtape/core)
puts a **Send to Agent** button on the page. Press it when you see a bug, and
your coding agent gets what you pressed, the answers of the server and where the
page stood. This entry point adds what Lithent knows: which components were drawn
again and why, and whether a `useBlocker` is holding a navigation.

```bash
npm install -D @axtape/core
npx @axtape/core init   # adds the Vite plugin

# or codex, cursor, antigravity, with the address of your dev server
npx @axtape/core connect claude --bridge-url http://localhost:5173
```

```tsx
import { mount } from 'lithent';
import { Outlet } from '@lithent/router';
import { LithentAxtape } from '@lithent/router/axtape';

export const Root = mount(() => () => (
  <>
    <Outlet />
    {import.meta.env.DEV && <LithentAxtape />}
  </>
));
```

It does nothing in a production build. [Four bugs, handed
over](https://superlucky84.github.io/lithent/ax-demo/) shows what an agent gets.

## Recording production bugs (`@lithent/router/recorder`)

Keep the last events of a session in memory, and export them as a small JSON
"tape" when an error screen shows. The tape is made by the flight recorder of
[`@axtape/core`](https://www.npmjs.com/package/@axtape/core); this entry point
adds what the router and the agent bridge did.

```ts
import { createFlightRecorder } from '@axtape/core/recorder';
import { createBrowserRouter } from '@lithent/router';
import { createLithentRecorder } from '@lithent/router/recorder';

const lithent = createLithentRecorder({
  onError: () => {
    const tape = recorder.exportTape('error screen');
    navigator.sendBeacon('/tapes', JSON.stringify(tape));
  },
});
const recorder = createFlightRecorder({ adapters: [lithent] });
recorder.start();

export const router = lithent.connect(createBrowserRouter, routes);
```

`connect` takes the function that makes the router, then its arguments:
`lithent.connect(createBrowserRouter, routes, { hydrationData })`. The router
calls its first loaders while it is being made, so this is how they are
recorded too.

- **What is recorded**: navigations, every `loader`, `clientLoader`, `action`
  and `clientAction` call in the browser, fetchers, blocked navigations, scroll
  positions and errors. Pass `bridge` to add the tools an agent calls on a
  `lithent/agent` bridge. Each entry has its start (`at`), duration (`ms`),
  `result`, and `done`, the order in which it finished. An entry without a
  `result` was still running. A loader or action that runs on the server is on
  the tape as the `fetch` of its data, in the tape's own `network` events.
- **What is not recorded**: values. Loader and form data, query values and tool
  arguments never enter the buffer; only their names do.
- **Paths and error messages are recorded.** Emails, phone numbers, card
  numbers, JWTs and `Bearer` or `Basic` credentials are masked in them, and
  messages lose the queries of their URLs and what follows 160 characters. Any
  other text stays: a path like `/reset/<token>`, or a value that your code
  writes into an error message.
- **`onError`** is called once per error that a route's error view shows. It is
  not called for a 4xx response, such as the 404 of an unknown address. For an
  `ErrorBoundary` from `lithent/helper`, pass `onError={lithent.capture}`.
  Nothing is sent or stored unless your `onError` does it.
- `maxEvents` (default `100`) limits the buffer. `lithent.clear()` empties it
  and `lithent.dispose()` stops recording.

### Replaying a race

When an older response arrives last and overwrites a newer one, the page shows
wrong text without any error. Give the replayer the tape and the right text:

```bash
npx @axtape/core repro tape.json --url http://localhost:5173 --expect '#results=b'
```

It repeats the clicks and lets the responses of your local server arrive in the
recorded order. It prints `REPRODUCED` while the bug is there and `FIXED` when
the page shows the expected text. `--export-test <file>` writes the same replay
as a Playwright test. This needs `@axtape/core` 0.4.0 or later, and Chrome and
`playwright-core` in your project (`npm install -D playwright-core`).

Only responses to `fetch` are put in order. A loader that reads IndexedDB or
waits for a timer runs at its local speed.

## Entry points

| Path                        | Runs in         | Contents                                                                                                                                                                                                                                                                                                                                                                                                                              |
| --------------------------- | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@lithent/router`           | browser, server | routers (`createBrowserRouter`, `createMemoryRouter`, `createHashRouter`), `RouterProvider`, `Outlet`, `Link`, `NavLink`, `Form`, `submit`, `href`, `redirect`, `data`, `isRouteErrorResponse`, `useFetcher`, `useFetchers`, `useBlocker`, `useViewTransitionState`, `createContext`, `RouterContextProvider`, `Meta`, `Links`, `ScrollRestoration`, `Scripts`, `useRevalidator`, `useBeforeUnload`, other hooks, `createRouterHooks` |
| `@lithent/router/server`    | server          | `createStaticHandler`, `StaticRouterProvider`, `serializeHydrationData`, `routeAssets`, `createCookie`, `createCookieSessionStorage`, `createMemorySessionStorage`                                                                                                                                                                                                                                                                    |
| `@lithent/router/devtools`  | browser (dev)   | `RouterDevtools`, `RouterDevtoolsProps`                                                                                                                                                                                                                                                                                                                                                                                               |
| `@lithent/router/agent`     | browser, server | `connectRouterAgent`, `RouterAgent`, `defineRouteAgent` — opt-in `lithent/agent` + WebMCP adapter (deny-by-default `loaderData`/`actionData`, mutating actions require `confirm` by default, 0B when unused)                                                                                                                                                                                                                          |
| `@lithent/router/axtape`    | browser (dev)   | `LithentAxtape`, `connectLithentAxtape` — adds redraws, blockers and agent actions to `@axtape/core` tapes in development (does nothing in production)                                                                                                                                                                                                                                                                                |
| `@lithent/router/recorder`  | browser         | `createLithentRecorder` — records router and agent events for `@axtape/core` tapes in production, without values (about 2 kB Brotli when used, 0B when unused)                                                                                                                                                                                                                                                                        |
| `@lithent/router/routes`    | Node (build)    | `route`, `index`, `layout`, `prefix`                                                                                                                                                                                                                                                                                                                                                                                                  |
| `@lithent/router/fs-routes` | Node (build)    | `flatRoutes()`                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `@lithent/router/vite`      | Node (build)    | Vite plugin (`serverLoaders`, `typegen`, `prerender`), `+types` generator (`generateRouteTypes`, `runTypegen`), SSG (`prerenderRoutes`, `collectStaticPaths`), app structure (`describeRoutes`), a size limit for screens (`screenSize`), and the `lithent-router typegen` and `lithent-router routes` CLI (needs `vite` 8)                                                                                                           |
| `@lithent/router/node`      | Node server     | `toRequest`, `sendResponse` for Express, Fastify, Koa, `node:http`                                                                                                                                                                                                                                                                                                                                                                    |
| `@lithent/router/virtual`   | types           | `/// <reference types="@lithent/router/virtual" />` types `virtual:lithent-router/routes`                                                                                                                                                                                                                                                                                                                                             |

Design notes and the differences from React Router are in
[docs/router](https://github.com/superlucky84/lithent/tree/main/docs/router).

## License

MIT
