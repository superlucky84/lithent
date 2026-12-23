# Browser contract tests

Run from the repository root:

```sh
pnpm install --frozen-lockfile
pnpm exec playwright install chromium
pnpm test:e2e:build
```

After building once, use `pnpm test:e2e`. To run a subset:

Select Firefox or WebKit with `LITHENT_E2E_BROWSER=firefox` or
`LITHENT_E2E_BROWSER=webkit`; the default is Chromium. Install the matching
engines with `pnpm exec playwright install chromium firefox webkit`.
Set `LITHENT_CHROME=/path/to/chromium` to use an existing Chromium installation
when Chromium is selected; otherwise Playwright uses its installed browser.
The mutation runner inherits the same selection and override.

```sh
pnpm test:e2e --project=concurrent --grep 'B-4/B-9'
pnpm exec tsc -p e2e/tsconfig.json
pnpm test:e2e:mutations
```

The two projects use the actual built base and concurrent cores. The 22 tests
cover the consumer checks, lifecycle/tearing checks, scheduler contracts,
context/lcontext, portal placement, real server rendering and hydration, keyed
row state and DOM identity, and real Vite boundary replacement. They also
exercise all five examples pages and all 42 English/Korean docs example routes,
including computed, shared store, keyed list, context and portal interactions.
The lifecycle documentation adds both language routes of example 22.
The release documentation checks both languages of the concurrent guides,
their live concurrent demo, language switching, navigation and cleanup.

`element.spec.ts` (lithent/element, not included in the count above) has two
parts. The R-1 check loads two lithent bundles on one page — two base copies in
the base project, a base host with a concurrent widget in the concurrent
project — and checks that they render and update independently; `?second=same`
on its fixture is the single-copy control used when diagnosing a failure. The
UMD suite loads the built `lithentElement.umd.js` into a plain page with no
build step, next to a host app on its own lithent copy, and checks upgrade,
CSS isolation in both directions, the shared adopted style sheet, attributes,
properties, cancelable events, slots and moves. The React test (MT-4) hosts
the widget in a React 18 app loaded from the `react`/`react-dom` UMD
development builds in `node_modules`, since the fixture server does not
prebundle CommonJS. They need `pnpm build` (or `pnpm build:element`) first.

`csp.spec.ts` (also outside the count) loads the built UMD bundles into a page
with a strict Content-Security-Policy and Trusted Types enforced. It checks
that the core and lithent/element render and update with no policy violation,
and that the `innerHTML` prop is the path Trusted Types rejects. It backs the
claims in [`SECURITY.md`](../SECURITY.md).

`agent-ui.spec.ts` (also outside the count) runs the
[`docs/agent-ui`](../docs/agent-ui/MANUAL_TEST_CHECKLIST.md) checklist M-1 to
M-7 on the built `lithent/agent` and `lithent/live` packages
(`e2e/fixtures/agent-ui/`): a local component driven by a person and through
its bridge, WebMCP through a mock `document.modelContext` /
`navigator.modelContext` and with none, a generated loan widget used in the
sandbox and in direct mode, a malicious widget that must not reach the host
(with an `allowNetwork` control and a host page under a strict CSP), forged
messages, approval through the host's dialog, the error → fix loop, a React 18
app around `<lithent-live>`, and a page that loads UMD scripts only. Tests in
which the browser is expected to refuse something use the plain Playwright test
and check what was refused. They need `pnpm build` first.

Each project starts fixture, examples and docs Vite servers on the fixed
loopback ports in [`ports.mjs`](./ports.mjs), which stay below the range the
operating system gives to outgoing connections. Existing servers are never reused. HMR edits an isolated copy
under `.e2e-work`; application sources and built cores are not edited by tests.
The fixture server disables dependency prebundling so core imports share the
same component registry. Examples/docs keep their original JSX/MDX settings.

Unexpected browser exceptions, console errors, failed requests and HTTP errors
fail the test. Retries are disabled. Failures retain screenshots and traces in
`test-results`; view the report with `pnpm exec playwright show-report` or open
a trace with `pnpm exec playwright show-trace <trace.zip>`.

The mutation command injects six isolated faults: wrong core, synchronous
low-priority updates, DOM rebuild instead of hydration, full reload instead of
boundary HMR, flattened dynamic JSX arrays, and an endless HMR replacement
that logs nothing. It succeeds only if the exact
targeted tests fail with the expected assertions, without skipped tests or
startup errors. JSON reports are saved under `test-results/mutations`.
Mutation flags are confined to these fixtures and the E2E server.

Performance judgments (A-3/B-1) and equivalence to a previous release (A-7)
remain separate from these functional tests. The canonical requirements,
design, implementation status and checklist are in
[`docs/concurrent-rendering`](../docs/concurrent-rendering/MANUAL_TEST_CHECKLIST.md).

`lifecycle-docs.spec.ts` adds three checks per core for bilingual lifecycle API
navigation and source, retained drafts and undo, stale search generations,
hidden instance saves, polling, permanent disposal and route/language cleanup.
The mock timer clock is controlled only in the retention test; the cleanup
check tracks the demo's real intervals and request timers.

`events.spec.ts` runs trusted alias transitions, nested dispatch, latest handler
native replacement timing on the target and ancestor, callback exceptions,
original prop callback dedup/remove and replacement order, and direct native
registration through ref/mountCallback for both built cores. The alias test
depends on the browser's microtask checkpoint between native listeners;
synthetic dispatch alone does not detect the preserved flat proxy regression.

```sh
pnpm exec playwright test e2e/lifecycle-docs.spec.ts e2e/release-docs.spec.ts
```

`hmr-stateless.spec.ts` checks stateless expression/block functions, default
exports, and nested `mount`/`lmount` components in one module. It exercises
repeated edits, parent state and props/children preservation, mounted child
state after a parent redraw, and edits while the components are unmounted.
All file edits stay in the isolated `.e2e-work` copy.

It also checks JSX lists, mount cleanup, and empty output becoming visible and
empty again, plus direct function calls from another module that keep the
caller's state. `hmr-mixed-exports.spec.ts` verifies that component-only changes
preserve parent state, while ordinary export changes update the importer and
clean up the previous root. `hmr-propagation.spec.ts` verifies that modules
without components pass their updates on: a store edit reaches the importing
component without a reload, and an edit to an entry that only renders reloads
the page once.

`hmr-storm.spec.ts` checks that every save settles: after the expected update,
HMR updates, reloads, Lithent HMR warnings and DOM changes must stop within
8 seconds and stay within per-scenario limits. It edits shared and nested
components, saves five times quickly, edits hidden components, a store, an
ordinary export, a circular import and the entry, makes a component throw,
saves a syntax error, and replaces a layout that renders `<html>` three times. The fixture watcher waits for each file write to
finish so rapid automated edits are not lost to change-event throttling.
