# flatRoutes() against React Router's — differential check

`@lithent/router/fs-routes` promises the same result as React Router's
`flatRoutes()` (docs/router REQUIREMENTS RQ-12), with one exception (DC-22):
files directly in the routes directory are routes only when they are route
modules (`.js .jsx .ts .tsx .md .mdx`). So ours runs on the whole random tree,
and React Router on the same tree without those other files. The unit tests
(`packages/router/src/tests/fs-routes.test.ts`) cover the documented rules;
this check runs **both implementations on random route folders** and compares
the route config (ids, files, paths, index, nesting, order) and the number of
collision warnings. When both throw (a segment with `*` or `:`), it compares
that both threw with the same message.

Not part of the test suite: it downloads React Router's package.

## Run

```bash
work=$(mktemp -d)
rr=$(experiments/flat-routes-diff/setup.sh "$work")     # outside the repo for npm
pnpm --filter @lithent/router build
node experiments/flat-routes-diff/harness.mjs "$rr" packages/router/dist/fs-routes.mjs "$work/tree" 4000 21
```

Arguments: React Router's module, ours, a scratch directory (deleted and
recreated each run), number of runs, seed.

## Result (2026-12-01, React Router 8.5.3, Node 22.23)

| Seeds | Runs | Same result | Both threw | Collision warnings | Routes compared |
|---|---|---|---|---|---|
| 11–15, 21–25 | 40,000 | 37,869 | 2,131 | 10,395 | 191,122 |

No difference, error messages included. One difference was found this way
and fixed: a folder with both `route` and `index` modules and an unusable name
now fails with React Router's text.

The check catches a broken copy: dropping the trailing `_` rule, reversing the
id-length order, or reading the routes directory unsorted each failed within
the first few runs. Leaving the non-module files in on React Router's side
differs on the first run, so the DC-22 exception really changes results.

Known difference left out of the random trees: `ignoredRouteFiles` uses Node's
`path.matchesGlob` (minimatch inside Node) instead of the `minimatch` package,
so on macOS and Windows a glob ignores case there, as Node's does.
