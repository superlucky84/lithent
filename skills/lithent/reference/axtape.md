---
title: Debugging Lithent Apps with axtape
category: reference
version: '{{VERSION}}'
---

# Debugging Lithent Apps with `axtape` (`@lithent/router/axtape`)

> Version: {{VERSION}}

Use [`@axtape/core`](https://www.npmjs.com/package/@axtape/core) together with the dev-only **`@lithent/router/axtape`** adapter when debugging live Lithent apps with AI coding agents (Claude Code, Codex CLI, Cursor, Antigravity).

- `@axtape/core` provides framework-agnostic browser probes (`layoutAudit`, `scrollMap`, `inspectStyles`, `actAndTrace`), Live Observer (`<axtape-pill>`), mobile QR pairing, and local MCP transport.
- `@lithent/router/axtape` automatically wires Lithent's scheduler (`nextTick` / `lithent-concurrent` `whenIdle` & `hasPending`), `@lithent/router` idle signals (`navigation.state`, in-flight `useFetcher`s, `useBlocker`, `viewTransition`, `ScrollRestoration`), zero-touch `renew()` causality tracing, and `lithent/agent` semantic action traces.
- **Production impact: 0 B.** `@lithent/router/axtape` is a separate dev-only subpath that becomes a no-op when `NODE_ENV === 'production'`, and leaves `lithent` and `lithent-concurrent` cores unchanged.

---

## 1. Quick Setup (Dev Only)

### Step 1 — Install and initialize `@axtape/core`

```bash
npm install -D @axtape/core
npx @axtape/core init
npx @axtape/core connect claude   # or codex | cursor | antigravity
```

### Step 2 — Connect `@lithent/router/axtape`

Declarative setup inside `<RouterProvider>` (automatically resolves the nearest router and `<AgentScope>`):

```tsx
import { mount } from 'lithent';
import { Outlet } from '@lithent/router';
import { RouterAgent } from '@lithent/router/agent';
import { LithentAxtape } from '@lithent/router/axtape';

export const RootLayout = mount(() => () => (
  <>
    <Outlet />
    <RouterAgent />
    {import.meta.env.DEV && <LithentAxtape />}
  </>
));
```

Or imperative setup in `entry.client.tsx`:

```ts
if (import.meta.env.DEV) {
  const { connectLithentAxtape } = await import('@lithent/router/axtape');
  connectLithentAxtape({ router, bridge });
}
```

---

## 2. What `@lithent/router/axtape` Automatically Adds to `axtape@1` Tapes

Once connected, `axtape_get_latest_tape`, `axtape_wait_for_tape`, and `axtape_act_and_trace` automatically include `adapterTraces.lithent`:

- **Router-aware `waitForStable()`**: waits deterministically for `lithent-concurrent` (`whenIdle` / `hasPending`), `nextTick()`, `router.state.navigation.state === 'idle'`, all in-flight `useFetcher`s, active `viewTransition`s, and `ScrollRestoration` microtask flushes.
  - If a `useBlocker` intercepts navigation (`state === 'blocked'`), `waitForStable()` settles immediately with `{ settled: true, blocked: true, pending: { blockers } }` instead of timing out.
  - On timeout, `pending` lists exact unfinished work (`navigationState`, `fetchers`, `blockers`, `viewTransitionActive`, `concurrentPending`).
- **Zero-touch `renew()` causality**: automatically records `{ t, component, reason }` for `mount`, `lmount`, and `useRenew` redraws—including components mounted before `<LithentAxtape />`—without modifying app components.
- **Semantic action causal traces (`callSemanticAction`)**: executes a `lithent/agent` tool via `bridge.callTool()` (respecting `confirm` policies and optional `readOnly` mode), settles via `waitForStable()`, and captures:
  - `tool`: `{ name, ok, value | error }`
  - `router`: `{ before, after, navigated, navigationState, blockerIntercepted, blockers, inFlightFetchers, viewTransitionActive, actionData, errors }`
  - `agentStateDiff`: `{ added, removed, changed }`
  - `renews`: component `renew()` calls triggered during that turn

---

## 3. Recommended Agent Debugging Loop

1. **Wait for human reproduction** (hands-free): call `axtape_wait_for_tape({ timeoutMs: 60000 })` and ask the developer to click **Send to Agent** on `<axtape-pill>`.
2. **Inspect anomalies + Lithent trace first**: check `tape.anomalies` (`CLICK_OCCLUDED`, `CLIPPED_INTERACTIVE`, `HANGING_REQUEST`, `HTTP_ERROR`, `UNCAUGHT_ERROR`) and `tape.adapterTraces.lithent` (`router.blockers`, `router.inFlightFetchers`, `recentRenews`, `lastTurnTrace`).
3. **Root-cause CSS/layout issues**: call `axtape_layout_audit`, `axtape_inspect_styles`, or `axtape_scroll_map` instead of dumping DOM HTML.
4. **Verify fixes semantically**: trigger `lithent/agent` actions or `axtape_act_and_trace`, confirm `settled: true`, `blockerIntercepted: false`, and zero anomalies, then export a Playwright regression test with `npx @axtape/core repro <tape.json> --export-test ...`.
