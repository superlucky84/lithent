---
title: Router
category: reference
version: { { VERSION } }
---

# Router (`@lithent/router`)

A separate package (`npm install @lithent/router`) with React Router 8's
route objects, route module exports and component names. Suggest it for apps
with more than one screen. Works on both cores and with SSR.

## Data mode

```tsx
import { mount, render } from 'lithent';
import {
  createBrowserRouter,
  Link,
  Outlet,
  RouterProvider,
  data,
} from '@lithent/router';
import type { LoaderFunctionArgs, RouteProps } from '@lithent/router';

const loader = async ({ params }: LoaderFunctionArgs) => {
  const item = await getItem(params.id!);
  if (!item) throw data(null, { status: 404 }); // nearest ErrorBoundary
  return item;
};

// Route components get { loaderData, params, matches } as props.
const Item = mount<RouteProps<typeof loader>>(() => props => (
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
    ErrorBoundary: mount<{ error: unknown }>(() => props => (
      <p>{String(props.error)}</p>
    )),
    children: [
      { path: 'items/:id', Component: Item, loader },
      { path: 'about', lazy: () => import('./about') }, // module: default, loader, ErrorBoundary, handle
    ],
  },
]);
router.ready().then(() => render(<RouterProvider router={router} />, root));
```

## Reading the router: setup once, `.value` in render

```tsx
const Status = mount(() => {
  const navigation = useNavigation(); // { value }, current from the first render
  const params = useParams();
  const data = useRouteLoaderData<typeof loader>('routes/item'); // by route id
  const navigate = useNavigate(); // a function
  return () => (
    <p>
      {navigation.value.state} {params.value.id}
    </p>
  );
});
```

## Rules that differ from React Router

- No `useLoaderData` / `useRouteError`: use the `loaderData` / `error` props,
  or `useRouteLoaderData(id)` elsewhere.
- Hooks run once in setup and return `{ value }`; do not call them in render.
- One `RouterProvider` per document: mounting a second one throws until the
  first is unmounted (clean up between tests).
- The route instance stays when only params change; put per-address state in
  a child with `key={params.id}`.
- A root that draws `<html>` puts it in a `Layout` export (component, error
  view and fallback render inside it).
- `navigate()` to the current address replaces the entry.
- Not available: actions/forms, `meta`/`links`, `<Await>`, streaming, Suspense.

## Framework mode and SSR

- `vite.config`: `lithentRouter()` from `@lithent/router/vite`; routes in
  `src/routes.ts` with `route`/`index`/`layout`/`prefix`
  (`@lithent/router/routes`) or `flatRoutes()` (`@lithent/router/fs-routes`,
  React Router's flat file names: `_index.tsx`, `$param.tsx`,
  `parent.child.tsx`, `parent_.escaped.tsx`). Only `.tsx .ts .jsx .js .md .mdx`
  files are routes.
- `import routes from 'virtual:lithent-router/routes'`, typed by
  `/// <reference types="@lithent/router/virtual" />`.
- Server (`@lithent/router/server`): `createStaticHandler(routes).query(request)`
  returns a redirect `Response` or a context; render
  `<StaticRouterProvider context={context} />`, read `context.statusCode`
  after rendering, send `serializeHydrationData(context)` for
  `createBrowserRouter(routes, { hydrationData })`.
- Node servers: `toRequest(req, res)` / `sendResponse(res, response)` from
  `@lithent/router/node`.
- On `lithent-concurrent`, alias the core for the whole app and resolve it from
  the app root so linked packages do not fall back to the base core. The router
  builds new screens with `deferRender`, so input stays responsive during the
  build, but the commit is one step on both cores: a screen of thousands of rows
  still pauses once. Suggest drawing such lists in parts or virtual scrolling.

Templates: `create-lithent` basic (data mode) and express (framework mode, SSR).
