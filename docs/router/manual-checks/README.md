# Manual checklist scripts — `@lithent/router`

Scripts for [MANUAL_TEST_CHECKLIST.md](../MANUAL_TEST_CHECKLIST.md), run in
Chromium with the `@playwright/test` that the repository's e2e tests use. They
work on an express template installed from packed tarballs (or from npm after
the release, M-8), outside the repository. Results are recorded in the checklist.

On your own machine: the repository's Node (`mise.toml`), `pnpm install`, and
`pnpm exec playwright install chromium` once. `setup.cjs` alone needs no
browser: after it, `npm run dev` in `$MANUAL_DIR/app` serves the copy on
http://localhost:3000.

```bash
pnpm build
export MANUAL_DIR=/tmp/lithent-router-manual
node docs/router/manual-checks/setup.cjs       # pack, copy the template, npm install, build
node docs/router/manual-checks/m5.cjs          # M-5 on the copy itself (dev server and build)
node docs/router/manual-checks/make-probe.cjs  # probe-base and probe-conc: the copy + the checklist's edits
node docs/router/manual-checks/m1.cjs probe-base 43311
node docs/router/manual-checks/m1.cjs probe-conc 43312
node docs/router/manual-checks/m239.cjs probe-base 43313
node docs/router/manual-checks/m239.cjs probe-conc 43314
node docs/router/manual-checks/m4.cjs 3        # 3 runs per page and core
node docs/router/manual-checks/m6.cjs          # React Router's flat routes examples
```

| Script | Checks |
|---|---|
| `setup.cjs` | the template installed as a user gets it: `lithent`, `lithent-concurrent`, `@lithent/lithent-vite` (with `@lithent/hmr-parser`), `@lithent/router` from tarballs of this branch; `PUBLISHED=1` installs from npm |
| `make-probe.cjs` | two copies with the edits the checklist names: a 1s delay, a log and `?boom` in the category loader; a panel opened later (RQ-17); NavLinks; a render throw button and `?crash` on the recipe route with its own `ErrorBoundary`; a header input; 6,000-row pages; `probe-conc` aliases `lithent` to `lithent-concurrent` |
| `m1.cjs` | M-1: the screen while loading, the last click wins, DC-7, RQ-17 |
| `m239.cjs` | M-2 history, scroll and links; M-3 SSR, hydration, statuses, escaping; M-9 render errors |
| `m4.cjs` | M-4: typing while 6,000 rows draw — no lost characters, concurrent handles keys sooner than base, the same final screen on both cores; frame gaps and long tasks are printed, not checked (DC-26) |
| `m5.cjs` | M-5: route chunks in the build; on the dev server, HMR of a component file, edits of a route module (component, loader, handle) and of a file its loader uses without a reload (DC-25), and the `routes.ts` reload |
| `m6.cjs` | M-6: each example of reactrouter.com/how-to/file-route-conventions as its own app, every URL of its tables over SSR, hydration and client navigation, and the router docs' mixed `routes.ts` |

Each script prints `PASS`/`FAIL` lines and exits non-zero on a failure. Ports
are fixed (433xx, 434xx); the servers are stopped at the end.
