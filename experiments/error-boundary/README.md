# Core render error boundary — measurement prototype

Asked on 2026-11-29 while deciding the router's error screen (docs/router
DESIGN DC-11): can the core take an error thrown while components render and
draw something else in its place, and what does that cost in size and speed?

This is a prototype for measuring. It is **not in `src/`**: apply
`catch-error.patch` to try it (`git apply experiments/error-boundary/catch-error.patch`).
Only the base core is done; `lithent-concurrent` would need its own version.

## API in the prototype

```tsx
const Boundary = mount((renew, _props, children) => {
  let error: unknown = null;
  catchError(e => (error = e)); // in setup
  const reset = () => ((error = null), renew());
  return () => (error ? <Fallback error={error} reset={reset} /> : <>{children}</>);
});
```

- `catchError(handler)` takes errors thrown while a component **under** it is
  set up, rendered or updated. The work that failed is dropped (as in
  1.26.2), `handler(error)` runs, and the boundary is drawn again in the same
  update, so a handler that only sets state shows the fallback.
- An error in the boundary's own render goes to the boundary above it, as in
  React. So does an error thrown by the fallback.
- Children passed in are covered at the first render too (see below).
- Without a boundary, errors behave as in 1.26.2. Errors in event handlers,
  timers and `mountCallback` are not render errors and are not taken.
- `renderToString` draws the fallback; an error no boundary takes is thrown.

## Where the errors are taken

1. **Update of a component's children** (`remakeNewWDom`, `src/diff.ts`):
   every node that is diffed gets a try/catch around its children. On a throw,
   `ops`/`retired` (from 1.26.2) and the components drawn since are cut back
   to where this node started; a catchError component then runs the handler
   and is drawn again, anything else passes the error up.
2. **A component that redraws itself** (`replaceWDom`, `src/wDom.ts`): when
   nothing on the way down took it, the nearest catchError component above the
   redrawn one does, and is redrawn.
3. **First build** (`makeNode`, `src/wDom.ts`): `h(Child)` runs the child at
   once, and JSX evaluates arguments first, so in `<Boundary><Bad /></Boundary>`
   `Bad` runs **before** `Boundary` exists. A component that fails here is left
   as an empty node and recorded (`failed`). The catchError component whose
   output the node ends up in takes it when it finishes drawing; one nobody
   takes is thrown by `render()`, at the end of a redraw, or by
   `renderToString` (`throwFailed`, exported for `lithent/ssr`).

Without (3), a boundary would only cover what its own render creates: enough
for a router `Outlet`, which renders the route component itself, but children
passed in would not be covered at the first render while they are on updates.
That is the kind of exception the project avoids, so the measured version has
(3).

## Behavior change without a boundary

`h(Comp)` for a component that throws no longer throws at that call: the error
comes from `render()`/`renderToString` (or the end of the redraw). Building
JSX outside a render, such as a module-level `const node = <Bad />`, now throws
at the next render instead of on that line.

## Tests

`src/tests/core-errorBoundary.test.tsx` (9, base core): first render with a
child throwing in render and in setup, update from above (the parent's update
still applies; reset brings the child back; the replaced child is cleaned up
once), a child that redraws itself, a new child failing in setup while the
components that stay keep their effects, nested boundaries, the boundary's own
render error, keyed rows (removed rows are not deleted twice), no boundary.
`ssr/src/tests/eb-proto.test.tsx` (2). The existing base suite passes (520).

## Results

Size (base UMD, brotli, `pnpm size`): 4,880B in 1.26.2.

| version | size | added |
|---|---|---|
| own content only: no (3), the boundary's own render taken too | 5,051B | +171B |
| measured version above, with `throwFailed` exported | 5,147B | +267B |

Speed (this container, Chromium, `experiments/memo-free-rows`, base = the
1.26.2 core, same helper build):

- `measure.mjs`, 10 samples, official scenarios: weighted script a-cache
  1.025, r-row 1.004; weighted total a-cache 0.992, r-row 0.990; heap after GC
  within 0.006MB. Largest single item: a-cache create 10k script +10.6%
  (items vary by up to ±15% here).
- `loop.mjs`, 40 repeats × 3 pages, run twice with the app order reversed:
  most ratios flip around 1 with the order (noise). Only r-row create
  (1.11 / 1.03) and clear (1.15 / 1.04) were above 1 both times, which may be
  the per-component checks. A few-percent call needs the official runner.

Found on the way (both cores, not about boundaries): after a failed update the
next update skips `updateCallback` once even when its dependencies changed
(`upS`, the position in the dependency list, is only reset when an update
commits). Recorded in docs/render-error-recovery IMPLEMENT Phase 3.

## Router-level, core unchanged (`outlet-probe.test.tsx`)

Asked after the numbers: without a core boundary, could the router still take
render errors at hydration? At a first draw, yes, and not only at hydration.
`h(RouteComponent)` runs the component and everything under it at once when
it is first made, so if the Outlet makes a **new** route component inside a
try/catch, the throw lands in router code. In an update `h()` only describes
the component; the Outlet calls `resolve()` on it to make it there and then.
A component node is never updated as a plain fragment (`checkSameFragment`),
so the made node replaces the previous page, which is cleaned up as usual.

Both cores, the 1.26.2 core unchanged, 6 tests:

- first render: a render error and a child's setup error show the error view;
- navigating to a page that throws: error view, the old page cleaned up once,
  nothing reported; navigating on works;
- a component made before the throw that renews itself later: no error;
- `renderToString` and `hydration` show the same error view, and hydration
  keeps the server's element;
- **not taken**: a later update of a route already on screen (its own
  renew, a params change that keeps the instance) — the 1.26.2 behavior: the
  error is reported and the screen stays.


## Middle option: a hook for failed redraws (`render-error-hook.patch`)

Asked next: the error is already reported exactly (the original error and
its stack); what the router lacks is a place to receive it. So the core only
hands a failed redraw over instead of letting it escape, and the router finds
the error view itself.

- Core (both, shared `src/utils/universalRef.ts`): `onRenderError(handler)`.
  When set, a redraw that throws calls `handler(error, wDom)` with the node
  the redraw started from; without it, nothing changes. Base calls it from
  `replaceWDom` **after** the failed diff is put away (called inside the
  catch, a renew from the handler took the abandoned output and was skipped);
  concurrent guards the whole pass, `startPass` included (it draws the root
  at once) and `resumePass` (deferred builds).
- Router stand-in (in the test): an Outlet per route level, which also takes
  errors of route components it makes (the section above). On a failed redraw
  the handler sets the error on the deepest route with an error view below
  the shallowest error already shown, and redraws whichever is higher: the
  failed component or that route's Outlet. If that still throws, the thrower
  is above that level: the next call moves one level up (deeper tentative
  errors are cleared). The first level that draws is the nearest error view
  of the route that threw, which is React Router's rule.
- Size: base 4,880 → 4,925B (+45B; over the 4,900B guard by 25B, still
  "~4.9KB"), concurrent 6,690 → 6,735B (+45B).
- Tests (`src/tests/core-renderErrorHook.test.tsx` in the patch), both cores,
  11 each: a page that throws on its own update; no page error view (the
  layout's takes it); an update from above that keeps the page instance (the
  gap of the Outlet-only version); the layout's own error (not given to the
  page); an error view that throws (one level up); an error outside every
  route (reported as before); first render (page view, or layout view); navigating to a page that
  throws and away (the error cleared); a deferred update failing in a later
  slice (concurrent); no handler (unchanged). Existing suites pass (base 520,
  concurrent 398).
- Speed: the code runs once per redraw, not per node. `loop.mjs` (40 × 3
  pages, the app order reversed in the second run), middle option against
  base: a-cache create 0.95 / 1.11, replace 0.99 / 1.03, update 1.07 / 0.86,
  clear 0.99 / 1.11; r-row create 1.05 / 0.95, replace 1.03 / 0.99, update
  0.99 / 0.97, clear 0.94 / 1.09. Every ratio changes side with the order:
  no difference shows.

Where the router can draw its error view with the hook and the Outlet:

| when | how |
|---|---|
| first render in the browser, server render, hydration | the Outlet makes the route component inside try/catch |
| navigating to another route (a new route component) | the same |
| a page on screen updates: its own renew, a child's renew, a params change that keeps the instance, an update from a layout, a deferred update | the hook, then the error goes up level by level |
| an error outside every route | not the router's: reported as before |

## Where the 267B of the full boundary go, and a lighter form

Removing one part at a time from `catch-error.patch` (base UMD brotli):

| part | bytes | what it is for |
|---|---|---|
| first-build record (`failed`, `throwFailed`, the claim in `draw`, the checks in `render()`/`replaceWDom`) | 115B | children passed in run before the boundary (`<Boundary><Bad /></Boundary>`) |
| try/catch around each node's children in the diff | 36B | updates below the boundary |
| nearest boundary above a component that redraws itself | 33B | a child's own renew |
| exports (`catchError`, `throwFailed`) | 21B | |
| shared recovery (`recover`, dropping drawn output) | 62B | |

Elsewhere, earlier measurements (docs/router DESIGN DC-19) put the upper
bounds of taking whole features out of the core at −24B (hydration branch),
−41B (portal), −73B (custom element props), −138B together, before the cost
of moving them out; small rewrites give single-digit bytes
(docs/benchmark/CORE_BUNDLE_ANALYSIS_2026_11.md).

**Lighter form (`catch-error-lite.patch`): children as a function.** If the
boundary takes `{() => <Widget />}`, its children are made inside its own
render, so the first-build record is not needed: a try/catch in `draw` (what
a component's render makes) takes its place. 5,037B (+157B), the 9 tests
pass with function children, the existing base suite passes, and apps
without a boundary see no change (no deferred first-build errors). Plain
children (`<Boundary><Widget /></Boundary>`) would again be missed at the
first render, so the form only holds if nothing can pass them: a core
`ErrorBoundary` component that takes a function child instead of exporting
`catchError` measures 5,104B (+224B); the same component in `lithent/helper`
keeps the core at +157B.
