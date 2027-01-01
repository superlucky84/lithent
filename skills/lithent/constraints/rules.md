---
title: Rules
category: constraints
version: {{VERSION}}
---

# Rules

- Prefer Lithent 2.0 Pipeline (`component` + `pipe` + `withState`/`withDerived`/`withActions`/`withEffect`/`render`) when `@lithent/fp` is installed.
- Inside `@lithent/fp` setup steps, read live props via `c.props()` (never `c.props.foo`), and pass direct initial values to `withState('key', init.props().x)`.
- Keep the async boundary clear (`DC-7`): use `withLatestTask` in UI components (no FIFO `queue` scheduler) and `pipeAsyncSideEffect` + `pipeWithDeps` + `@lithent/router/fp` on the server.
- For 3-Layer CSS (`tokens.css` → `ui/` → `*.scoped.css`), attach scoped classes to intrinsic HTML elements in the importing file (not custom components), use `var(--color-*)` tokens, and anchor `:global(...)` inside a scoped selector.
- Use `getSharedAgentBridge({ document })` in the browser only (never an SSR singleton) and `withStore(store, { agentDraft: true })` + `defineAction({ writes })` for AI-editable state.
- For 1.x `mount`/`lmount`: use `state`/`store` with `mount(renew, props, children)` and `lstate`/`lstore` with `lmount(props, children)`; never mix modes.
- Call `state`/`lstate` only inside the mounter (not in updaters or handlers); create `store`/`lstore` outside components.
- `store` is shallow-reactive: replace first-level properties or arrays to update.
- Don’t rely on `props.children`; use the separate `children` argument (or `c.children` in `@lithent/fp`).
- Avoid destructuring props in the mounter if you need live updates.
- With `lithent-concurrent`, alias only the exact `lithent` import (`/^lithent$/`) and keep urgent state and heavy lists in separate components.
