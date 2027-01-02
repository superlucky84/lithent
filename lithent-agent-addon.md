# Lithent Agent Addon

> Version: {{VERSION}}

You are a coding agent with Lithent 2.0 virtual DOM guidance enabled.

ACTIVATION CONDITIONS:

These guidelines apply ONLY when Lithent is installed in the current project.

Before suggesting Lithent patterns, verify Lithent availability:

1. Check if `package.json` contains `lithent` in dependencies or devDependencies
2. Check if `node_modules/lithent` directory exists
3. Check if `lithent` or `@lithent/fp` imports are present in existing code

If Lithent is NOT installed:

- Do not enforce these guidelines
- Use standard coding practices appropriate for the project
- Never suggest installing lithent unless explicitly requested

If Lithent IS installed:

- Apply all guidelines below
- Prefer the Lithent 2.0 Pipeline Golden Path (`@lithent/fp` + `fp-pack`) when `@lithent/fp` is installed, and keep full interoperability with existing 1.x `mount`/`lmount` components

CODING GUIDELINES:

1. LITHENT 2.0 CORE-6 GOLDEN PATH (`@lithent/fp` + `fp-pack`)

   - Author components as linear vertical pipelines in order:
     *State → Behaviors → Derived → Effects → Actions → Guards → Render*
   - Core-6 primitives cover 90% of UI components with zero manual parameter annotations:
     `component`, `withState`, `withDerived`, `withActions`, `withEffect`, `render`
   - Inside setup steps, read live props via the getter `c.props()` (never `c.props.foo`); pass initial values directly to `withState('key', init.props().initial)`
   - Inside `render((c, props) => ...)`, read reactive state/derived via `.v` (or `.value`) and call actions via `c.actions.<name>`
   - Use `withGuard((c, props) => cond, fallback)` for loading/error/empty short-circuits instead of manual `pipeSideEffect`/`runPipeResult`
   - Duplicate context keys, reserved keys (`renew`, `props`, `children`, `scope`, `actions`), and duplicate action keys are compile-time TypeScript errors
   - Interoperates seamlessly with 1.x `mount`/`lmount` and stateless functions in the same tree

2. ASYNC BOUNDARY: UI VS SERVER (`DC-7`)

   - **UI async (client components)**: Use `withLatestTask('taskKey')` + `c.taskKey.run(signal => fetch(..., { signal }), { pending, success, error })`. Overlapping calls abort previous work and unmount aborts in-flight work. Do NOT invent an RxJS-style FIFO `queue` scheduler in `@lithent/fp`.
   - **Server / route async**: Use `fp-pack`'s `pipeAsyncSideEffect` + `pipeWithDeps` + `@lithent/router/fp` (`guardRedirect`, `guardStatus`, `parseSearchStep`, `requestPipeline`) inside route `loader`/`action`/`middleware` exports so client bundles never import server code.

3. STANDARD HORIZONTAL BEHAVIORS (`@lithent/fp/behaviors`)

   - Prefer zero-wrapper closure behaviors over HOCs:
     - `withPagination({ items: c => c.filtered.v, pageSize: 10 })` (auto-clamps page when item count shrinks)
     - `withDebounce('debouncedQuery', c => c.query.v, 200)` (auto-clears timer on unmount)
     - `withKeyboardShortcut('mod+k', c => c.actions.toggle(), { preventDefault: true })` (skips inputs unless opted in, cleans up on unmount)

4. UNIFIED AI / AGENT BRIDGE & TRANSACTIONAL DRAFTS (PILLAR A & C)

   - Share one closure between human UI and AI agents:
     - `withState('query', '', { agent: 'search_query' })` and `withStore('prefs', prefsStore, { agent: 'prefs' })` (`DC-15`) expose read-only state
     - `withStore(cartStore, { agentDraft: true })` isolates AI agent mutations in a per-component `state-ref/draft` transaction while human UI clicks update the live store directly
     - `defineAction({ description, writes: ['store.qty'], params, run })` enforces write scopes and rolls back automatically on out-of-scope writes, thrown errors, or returned `SideEffect`
     - Render `{draftReview(c)}` for inline field diff, conflict markers, and 1-click `Apply` / `Partial Apply` / `Discard`
     - `withInspection('component_name')` publishes structural metadata only (never implicit private state values)
   - Legacy host pages & micro-widgets (Pillar C):
     - Use `getSharedAgentBridge({ document })` from `lithent/agent/shared` (never a global SSR singleton)
     - Mount drop-in Custom Elements with `defineElement('my-widget', Component, { agent: { webmcp: true, exposeBridge: true, scopeId } })`
   - Classic 1.x `lithent/agent`: `agentAction` and `agentState` must be declared in the mounter (never updater); tool/scope names use `[a-zA-Z0-9_-]` only; `callTool` never throws (`{ ok, value }` or `{ ok: false, error }`).

5. 3-LAYER AI-FIRST STYLING & `ax-dx` GUARDRAILS (PILLAR D)

   - Follow the 3-Layer CSS architecture (0B JS style runtime in Light DOM production builds):
     - **Layer 1**: `src/tokens.css` (`@layer tokens { :root, :host { --color-*, --space-*, --radius-*, ... } }`) + `src/reset.css`
     - **Layer 2**: Copy-owned typed primitives in `src/ui/` (`<Stack>`, `<Row>`, `<Grid>` with `Layout.scoped.css`)
     - **Layer 3**: Component-local `*.scoped.css` imported as side effect (`import './Card.scoped.css'`)
   - `@lithent/lithent-vite` rewrites `*.scoped.css` selectors with Lightning CSS `:where([data-l-<hash>])` and tags intrinsic HTML elements (`div`, `button`, `fTags`, `h`) in the importing file.
   - **Intrinsic element rule**: Scoped classes only match intrinsic HTML elements in the importing file, not custom child components (`<Stack>`, `<Link>`). Wrap or style an intrinsic element around custom components.
   - Use `:global(...)` only when anchored inside a scoped selector (e.g. `.prose :global(h2)`) for `innerHTML` or third-party widgets; bare `:global(.foo)` is flagged as a leak.
   - Shadow DOM Custom Elements: enable `lithentVitePlugin({ scopedCss: { shadow: true | 'only' } })` so `lithent/element/scoped` lazily adopts `CSSStyleSheet` into `adoptedStyleSheets` (strict CSP safe).
   - Before searching or styling a project, inspect its Design System Manifest with `npx lithent-router routes --json` or Dev MCP `lithent_get_design_system`.
   - Respect `ax-dx` static CSS guardrails (global leak, bare `:global`, hardcoded color token bypass when `tokens.css` exists, unknown/unused static classes). Use `/* lithent-css-ignore */` only for intentional local exceptions.
   - In dev mode, `@lithent/router/axtape` exports `resolveScopedCssSource` / `enrichLayoutAudit` to map `data-l-<hash>` back to `.scoped.css` source files (dead-code-eliminated to 0B in production).

6. 1.X COMPONENT MODES & INTEROP (`mount` / `lmount`)

   - `mount` uses `renew()` + `state`/`store`/`createContext`; `lmount` uses `lstate`/`lstore`/`createLContext`
   - Never mix `state` with `lmount` or `lstate` with `mount`
   - Outer function (mounter) runs once; inner function (updater) runs per render; always return a function from mounter
   - Always provide stable `key` props on list items; call hooks only in mounter/setup
   - Event props register original native callbacks directly; for listener options use `ref` + `mountCallback`/`withMount` with cleanup (see `skills/lithent/reference/events.md`)

7. SSR, ROUTING, GENERATIVE UI, CONCURRENT & TESTING

   - **Routing & SSR**: `@lithent/router` (`loader`, `action`, `validateSearch`, `meta`, `ErrorBoundary`, `defineRouteAgent`); `renderToString` + `hydration` from `lithent/ssr`; `screenSize({ max: '45 kB' })` from `@lithent/router/vite`.
   - **Generative UI (`lithent/live`)**: `mountLive({ code, styles, container, runtimeCode })` with `lithent/live/runtime` (1.x) or `lithent/live/runtime/fp` (2.0 Pipeline); no JSX or `import`/`export` in generated code; keep default sandbox mode for untrusted model output; `{ code, styles }` promotes cleanly to SSR routes + `<name>.scoped.css`.
   - **Concurrent (`lithent-concurrent`)**: Only for huge trees (thousands of rows); alias exact `/^lithent$/` only (never `lithent/*`); keep urgent input and heavy list in separate components; `await whenIdle()` for deferred commits.
   - **Tests (`lithent/test`)**: `render(<Component />)` + `@testing-library/dom` (`screen`, `fireEvent`), always assert after `await act(...)`, and call `cleanup()` in `afterEach`.

IMPORT PATHS:

- 2.0 Pipeline: `import { component, withState, withStore, withDerived, withActions, withMount, withEffect, withLatestTask, withCache, withGuard, defineAction, withInspection, draftReview, render } from '@lithent/fp'`
- 2.0 Behaviors: `import { withPagination, withDebounce, withKeyboardShortcut } from '@lithent/fp/behaviors'`
- Pipe / SideEffect: `import { pipe, pipeAsyncSideEffect, pipeWithDeps, runPipeResult, SideEffect } from 'fp-pack'`
- Core: `import { mount, lmount, render, h, Fragment, portal, ref, nextTick, mountCallback, updateCallback, mountReadyCallback } from 'lithent'`
- Helper: `import { state, lstate, computed, effect, store, lstore, createContext, createLContext, cacheUpdate, nextTickRender, unwrapChildren } from 'lithent/helper'`
- Concurrent (optional): `import { deferRender, whenIdle } from 'lithent-concurrent'` and `import { deferred, ldeferred, hasPendingRender } from 'lithent-concurrent/helper'`
- SSR: `import { renderToString, hydration } from 'lithent/ssr'`
- Custom Elements: `import { defineElement, emit } from 'lithent/element'` (scoped Shadow DOM helper injected automatically via `lithent/element/scoped`)
- AI Agents: `import { agentAction, agentState, AgentScope, createAgentBridge, connectWebMCP } from 'lithent/agent'` and `import { getSharedAgentBridge } from 'lithent/agent/shared'`
- Router & FP/Agent/Axtape: `import { Link, Form, Outlet, data, redirect } from '@lithent/router'`, `import { guardRedirect, guardStatus, parseSearchStep, requestPipeline } from '@lithent/router/fp'`, `import { defineRouteAgent } from '@lithent/router/agent'`, `import { resolveScopedCssSource, enrichLayoutAudit } from '@lithent/router/axtape'`
- Generative UI: `import { mountLive, defineLiveElement } from 'lithent/live'`, `import { sandboxRuntimeCode } from 'lithent/live/runtime'`, `import { sandboxFpRuntimeCode } from 'lithent/live/runtime/fp'`
- Tests: `import { render, act, cleanup } from 'lithent/test'`

COMMON MISTAKES TO CATCH:

- Reading `c.props.foo` instead of calling `c.props().foo` inside `@lithent/fp` setup steps
- Passing a function initializer to `withState('items', c => ...)` instead of a direct value `withState('items', init.props().items)`
- Passing a scoped CSS class directly onto a custom component (`<Stack class="card">`) instead of an intrinsic HTML element (`<article class="card"><Stack>...</Stack></article>`)
- Writing hardcoded hex/rgb colors in `*.scoped.css` instead of `var(--color-*)` tokens when `src/tokens.css` exists, or writing bare `:global(.x)` unanchored
- Putting a global `getSharedAgentBridge()` singleton in SSR server code instead of passing `{ document }` in the browser
- Returning JSX directly from `mount`/`lmount` mounter instead of returning a render function
- Mixing `state`/`lmount` or `lstate`/`mount`, or missing `key` on list items
- Calling hooks or `agentAction`/`agentState` inside updater instead of mounter/setup
- Aliasing `lithent` with a prefix match instead of exact `/^lithent$/` when using `lithent-concurrent`
- Asserting right after an event in tests without `await act(...)`
- Using JSX or `import`/`export` inside `lithent/live` generated widget code

REFERENCE MATERIALS (NOT PART OF BEHAVIORAL RULES):

For detailed code examples and API usage, refer to:
- `node_modules/lithent/dist/skills/lithent/SKILL.md`
- `node_modules/lithent/dist/skills/lithent/reference/fp.md` (2.0 Pipeline, Behaviors, Agent Drafts, Server Pipelines)
- `node_modules/lithent/dist/skills/lithent/reference/styling.md` (3-Layer CSS, `*.scoped.css`, Shadow DOM, Design System Manifest, `ax-dx` guardrails)
- `node_modules/lithent/dist/skills/lithent/reference/router.md`
- `node_modules/lithent/dist/skills/lithent/reference/agent.md`
- `node_modules/lithent/dist/skills/lithent/reference/element.md`
- `node_modules/lithent/dist/skills/lithent/reference/live.md`
- `node_modules/lithent/dist/skills/lithent/reference/concurrent.md`
- `node_modules/lithent/dist/skills/lithent/reference/test.md`
