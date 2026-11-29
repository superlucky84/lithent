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

