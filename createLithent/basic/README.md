# Lithent + Vite (SPA)

A client-side [Lithent](https://superlucky84.github.io/lithent/) app built with
Vite, TypeScript and Tailwind CSS v4. It ships with a small recipe catalog that
shows the main Lithent patterns; delete the demo when you are ready to build
your own app.

## Getting started

Requires Node.js 20.19 or 22.12+ (`.nvmrc` selects 24.22.1).

```bash
npm install
npm run dev
```

pnpm and yarn work too (`pnpm install`, `pnpm dev`).

## What the demo shows

| Route                | File                                | Lithent pattern                                     |
| -------------------- | ----------------------------------- | --------------------------------------------------- |
| `/`                  | `src/routes/_index.tsx`             | `mount` + `renew()` next to `lmount` + `lstate`     |
| `/:category`         | `src/routes/$category.tsx`          | Closure variables as state, `computed`, keyed lists |
| `/:category/:recipe` | `src/routes/$category_.$recipe.tsx` | Shared `store` (the header badge follows it)        |
| anything else        | `ErrorBoundary` in `src/root.tsx`   | Not found                                           |

Routing comes from [`@lithent/router`](https://github.com/superlucky84/lithent/tree/main/packages/router),
modeled on React Router. Each page exports a `loader` that runs before the page
is drawn; the page gets its result as the `loaderData` prop. A loader that
throws `data(null, { status: 404 })` shows the Not Found page.

Favorites are saved in `localStorage` and read in `mountCallback`, after the
first render.

## Routes

`src/router.ts` lists the routes as objects (React Router's data mode). Each
page is loaded on demand, in its own chunk:

```ts
{ id: 'routes/$category', path: ':category', lazy: () => import('@/routes/$category') },
```

Add a page: create a file in `src/routes/` that exports a component (and a
`loader` if it needs data), then add a route for it in `src/router.ts`. Use
`<Link to="/path">` from `@lithent/router` for internal links.

### Framework mode: routes from file names

The express template takes its routes from the file names in `src/routes/`
instead. This app is ready for it: the code is in comments, and the pages stay
as they are.

1. `vite.config.js`: uncomment the two `lithentRouter` lines.
2. `src/routes.ts`: uncomment the export (`flatRoutes()`).
3. `src/router.ts`: delete the router at the top and its imports, and uncomment
   the three lines at the bottom.

Then `_index.tsx` is `/`, `$category.tsx` is `/:category` and
`$category_.$recipe.tsx` is `/:category/:recipe`; a new file is a new page. The
express template's README has the whole naming table.

## Project structure

```
src/
├── index.tsx          # Draws the router into #app
├── router.ts          # The routes
├── root.tsx           # Layout (header, loading bar), error page
├── routes/            # One file per page
├── routes.ts          # Used only in framework mode
├── favorites.ts       # Shared favorites store
├── data/recipes.ts    # Demo data
├── components/        # Header, Counters, NotFound
└── input.css          # Tailwind entry
```

## Start your own app

1. Replace `src/routes/` and `src/data/` with your own pages and data, and list
   them in `src/router.ts`.
2. Remove `src/favorites.ts` and `src/components/Counters.tsx` if you do not
   need them.

## Scripts

- `npm run dev` — dev server with HMR
- `npm run build` — production build into `dist/`
- `npm run preview` — serve the production build
- `npm run lint` / `npm run lint:fix` — ESLint
- `npm run format` / `npm run format:check` — Prettier
- `npm run type-check` — TypeScript

## Deploying

The build is static files in `dist/`. Because routing uses the History API,
configure your host to serve `index.html` for unknown paths (often called an
SPA fallback or rewrite rule).

## Tech stack

Lithent, Vite 8, TypeScript, Tailwind CSS v4, ESLint 9, Prettier and
`@lithent/lithent-vite` for component HMR. JSX is configured with
`"jsx": "react-jsx"` and `"jsxImportSource": "lithent"` in `tsconfig.json`.
