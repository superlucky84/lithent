# Lithent + Express (SSR)

A server-rendered [Lithent](https://superlucky84.github.io/lithent/) app with
Express, Vite, TypeScript and Tailwind CSS v4. Pages are rendered on the server,
then hydrated in the browser. It ships with a small recipe catalog that shows
the main Lithent patterns; delete the demo when you are ready to build your own
app.

## Getting started

Requires Node.js 20.19 or 22.12+.

```bash
npm install
npm run dev
```

Open http://localhost:3000. pnpm and yarn work too (`pnpm install`, `pnpm dev`).

For production:

```bash
npm run build   # builds into dist/
npm run start   # NODE_ENV=production node server.js
```

## What the demo shows

| Route                | File                                | Lithent pattern                                     |
| -------------------- | ----------------------------------- | --------------------------------------------------- |
| `/`                  | `src/routes/_index.tsx`             | `mount` + `renew()` next to `lmount` + `lstate`     |
| `/:category`         | `src/routes/$category.tsx`          | Closure variables as state, `computed`, keyed lists |
| `/:category/:recipe` | `src/routes/$category_.$recipe.tsx` | Shared `store` (the header badge follows it)        |

Routing comes from [`@lithent/router`](https://github.com/superlucky84/lithent/tree/main/packages/router),
modeled on React Router. Each page exports a `loader`: it runs on the server for
the first request and in the browser on client-side navigation, and the page
gets its result as the `loaderData` prop. The demo reads local data from
`src/data/recipes.ts`; replace it with your API or database call. Each page can
also export `meta` and `links` (rendered by `<Meta />` and `<Links />` in
`src/root.tsx`), and `<Scripts />` emits hydration data, route `modulepreload`
links, and the client entry script declaratively from `src/entry.server.tsx`.
Per-route `+types` definitions are generated automatically under
`.lithent-router/types` (`npm run type-check` runs `lithent-router typegen && tsc --noEmit`).

Favorites are saved in `localStorage` and read in `mountCallback`, which runs in
the browser after hydration, so the server and the first client render match.

## Routes

### From file names (the default)

`src/routes.ts` calls `flatRoutes()`, which turns the files in `src/routes/` into
URLs with React Router's flat routes convention. Add a page by adding a file:

| File in `src/routes/`    | URL                  | Notes                                                      |
| ------------------------ | -------------------- | ---------------------------------------------------------- |
| `_index.tsx`             | `/`                  | The index page                                             |
| `about.tsx`              | `/about`             |                                                            |
| `$category.tsx`          | `/:category`         | `$name` is a param                                         |
| `concerts.tsx`           | `/concerts`          | A layout for the `concerts.*` files: it draws `<Outlet />` |
| `concerts._index.tsx`    | `/concerts`          | The index inside that layout                               |
| `concerts.$city.tsx`     | `/concerts/:city`    | `.` nests inside the file before it                        |
| `$category_.$recipe.tsx` | `/:category/:recipe` | A `_` after a segment keeps the page out of its layout     |
| `_auth.tsx`              | (none)               | `_name` is a layout without a path                         |
| `_auth.login.tsx`        | `/login`             | Inside `_auth`                                             |
| `($lang).about.tsx`      | `/:lang?/about`      | `(…)` is optional                                          |
| `files.$.tsx`            | `/files/*`           | `$` alone is a splat                                       |
| `sitemap[.]xml.tsx`      | `/sitemap.xml`       | `[…]` escapes `.` `$` `_` `(`                              |
| `blog/route.tsx`         | `/blog`              | A folder is one route; other files in it are not routes    |

Only `.tsx`, `.ts`, `.jsx`, `.js`, `.md` and `.mdx` files are routes, so styles
and data can sit next to the pages. `.mdx` pages work through
`@lithent/lithent-mdx`. Note that `_` means "layout without a path" here; in
earlier versions of this template it marked a parameter.

### Listing routes by hand

Prefer one list of every URL? `src/routes.ts` has it ready in a comment: delete
the `flatRoutes()` export and uncomment the list below it. Nothing else changes:
the route ids, the server and the Vite config stay the same.

```ts
import { index, route } from '@lithent/router/routes';

export default [
  index('routes/_index.tsx'),
  route(':category', 'routes/$category.tsx'),
  route(':category/:recipe', 'routes/$category_.$recipe.tsx'),
] satisfies RouteConfig;
```

The two can be mixed: `[...(await flatRoutes()), route('about', 'pages/about.tsx')]`.

### Links, errors and loading

- Use `<Link to="/path">` from `@lithent/router` for internal links: it renders a
  real `<a href>` and navigates without a full page load.
- A loader that throws `data(null, { status: 404 })` answers with HTTP 404; the
  `ErrorBoundary` in `src/root.tsx` draws the Not Found page. Addresses that match
  no route get it too, and any other error gets the Oops page.
- A message for the visitor goes into `data`:
  `throw data('This recipe is private.', { status: 403 })`. Both pages show it, in
  production too.
- While the next page's loader runs, the current page stays and a bar shows at
  the top (`useNavigation()` in `src/root.tsx`).

## Project structure

```
server.js              # Express: Vite in development, dist/ in production, one handler for every page
src/
├── root.tsx           # <html> layout, error page, page title
├── routes.ts          # Which file is which URL
├── routes/            # One file per page
├── entry.client.tsx   # Hydrates the server's HTML in the browser
├── entry.server.tsx   # Renders a request to HTML on the server
├── components/        # Header, Counters, NotFound, Oops
├── data/recipes.ts    # Demo data
├── favorites.ts       # Shared favorites store
└── main.css           # Tailwind entry
```

`npm run build` writes the browser build to `dist/client` and the server build
to `dist/server`; `npm run start` serves both.

## Start your own app

1. Replace the files in `src/routes/` and `src/data/`.
2. Remove `src/favorites.ts` and `src/components/Counters.tsx` if you do not
   need them, and the `<Header />` in `src/root.tsx`.
3. Keep `src/root.tsx`, the two `entry` files and `server.js`: they connect the
   server render to the browser.

## Notes

- Component HMR for `.tsx` and `.mdx` files comes from `@lithent/lithent-vite`.
- `server.js` hands Express's request to the router with `toRequest` and sends
  its answer with `sendResponse` (`@lithent/router/node`). The same two calls
  work for Fastify, Koa or plain `node:http`.
