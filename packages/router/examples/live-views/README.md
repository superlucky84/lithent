# Saved Live views and SSR routes

Use Node 24 and the workspace dependencies. From the repository root run
`pnpm install --frozen-lockfile` and `pnpm build:sequence`, then run

```sh
cd packages/router/examples/live-views
node seed.mjs
node server.mjs
```

Open [the saved view](http://127.0.0.1:24281/views/orders), click **Add order**,
then open [the SSR route](http://127.0.0.1:24281/summary). Both read the same
SQLite counter. Restarting the server preserves it. Seeding updates the source
and grants while preserving the count. Set `VIEWS_DB` to override
`~/.lithent-views.sqlite`. Keep the file outside the web root.

## Where code runs

- A trusted host calls `save(owner, id, source, grants)`. Try editing
  `orders.js.txt`, seeding again and reloading the saved view. No rebuild is
  required. The checked-in SSR component stays unchanged.
- The loader sends only the view source, approved dependency values and the
  button flag. The source runs in a scripts-only iframe with network access
  disabled. `pipeWithDeps` gets the count only with the `readCount` grant.
- The host owns the form. Its action checks the request origin, operation,
  owner and current `increment` grant before updating the row. A 303 redirect
  lets the browser reload without resubmitting.
- The promoted component uses the same data and action on a normal route.
  Its loader leaves the stored source out of the hydration data.

This example supports a single local user. Both routes call `ownerFor(request)`
in `app/storage.server.mjs`. It grants the demo identity only on 127.0.0.1
outside production and otherwise returns 403. For deployment, replace that
resolver with a verified session lookup, reject unauthenticated requests and
use a built SSR server. Enforce CSRF protection and restrict who can grant access.
Only pass data the view author may read. Keep credentials on the server.

## Promote a reviewed expression

Review the local expression as application code first. Promotion gives it
the same privileges as other server and browser modules. Use a pure function
of the input and deps that returns an fTags node. The script checks the saved
source against your local file, keeps fTags, writes a new route and regenerates
route types. It refuses to overwrite files. The generator reads the Live
runtime imports in this checkout and infers untyped helper parameters using
the TypeScript language service. Both modes check the entire example before
returning. A failed check removes the unchanged candidate and regenerates
types so you can retry with the same name. Browser-only APIs and stateful
widgets still need a separate SSR design.

```sh
node promote.mjs orders overview orders.js.txt
../../../../node_modules/.bin/tsc --noEmit
```

For a GitHub PR instead, start with a clean checkout at the latest
`origin/main`, authenticated Git and GitHub CLI, and an unused route name.
The following commands generate and type-check the route, commit only the new
file, push the branch and open a PR for review.

```sh
git switch -c promote/report origin/main
node promote.mjs orders report orders.js.txt --pr
```

## Verify

```sh
node views.test.mjs
node ../../bin/lithent-router.mjs typegen --app-dir app
../../../../node_modules/.bin/tsc --noEmit
../../../../node_modules/.bin/vite build
../../../../node_modules/.bin/playwright test --config playwright.config.mjs
```

Playwright uses an isolated SQLite file and port 24282. Install its Chromium
browser or set `LITHENT_CHROME` to a local Chromium executable.
