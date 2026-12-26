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
# or codex | cursor | antigravity; the URL is that of the Vite dev server
npx @axtape/core connect claude --bridge-url http://localhost:5173
```

Without `--bridge-url`, an agent that starts before the dev server, or a dev server on another port, waits for a tape on a bridge that the page does not use.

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
- **Zero-touch `renew()` causality**: automatically records `{ t, component, reason }` (`t` is on the clock of `tape.events`) for `mount`, `lmount`, and `useRenew` redraws—including components mounted before `<LithentAxtape />`—without modifying app components.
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

---

## 4. Direct `lithent/agent` MCP Bridge (`@lithent/lithent-vite`)

To let local AI coding agents call your app's `lithent/agent` tools directly (without duplicating `@axtape/core`'s DOM probes), enable `agentMcp` on `@lithent/lithent-vite`:

```ts
// vite.config.ts (works in both standalone Vite and Express middlewareMode: true)
import { defineConfig } from 'vite';
import lithentVitePlugin from '@lithent/lithent-vite';

export default defineConfig({
  plugins: [
    lithentVitePlugin({
      agentMcp: true, // or { readOnly: true, path: '/__lithent_mcp' }
    }),
  ],
});
```

- **Dev-only (`apply: 'serve'`)**: 0 B in `vite build`, loopback-only (`127.0.0.1` / `::1`) by default, respects `confirm` policies and optional `readOnly: true`.
- **MCP endpoint**: `http://127.0.0.1:<port>/__lithent_mcp` (Streamable HTTP) or stdio bridge via `npx lithent-agent-mcp --url http://127.0.0.1:<port>/__lithent_mcp`.
- **Tools**: `lithent_list_clients`, `lithent_list_tools`, `lithent_get_state`, `lithent_call_tool` (returns `@lithent/router/axtape` `LithentTurnTrace` automatically when `<LithentAxtape />` / `connectLithentAxtape` is active), `lithent_get_trace`, and with `@lithent/router` 0.10 or later `lithent_get_routes`.
- **From the screen to the code**: give `lithent_get_routes` the `url` of a tab from `lithent_list_clients` to get the files behind that screen, with their loaders, actions, agent tools and tests. Give it a file to get every screen that uses it, to know what to check after a change. It is the answer of `npx lithent-router routes [address | file] --json`, so without the MCP server run the command.
- **Approval and timeouts**: a call to a `requiresConfirm` tool ends when the user rejects it or the approved tool finishes, with no server timeout. Calls to other tools end after `timeoutMs` (default 15 s). An error says whether the tool did not start or may have run; in the second case read `lithent_get_state` before calling it again.

---

## 5. Production Tapes and Race Replay (`@lithent/router/recorder`)

`@lithent/router/axtape` above is for development only. To record in production, use `@axtape/core/recorder` with `@lithent/router/recorder` (needs `@lithent/router` 0.7 and `@axtape/core` 0.4):

```ts
import { createFlightRecorder } from '@axtape/core/recorder';
import { createBrowserRouter } from '@lithent/router';
import { createLithentRecorder } from '@lithent/router/recorder';

const lithent = createLithentRecorder({
  // Called once per error screen; not for 4xx responses.
  onError: () => {
    const tape = recorder.exportTape('error screen');
    navigator.sendBeacon('/tapes', JSON.stringify(tape));
  },
});
const recorder = createFlightRecorder({ adapters: [lithent] });
recorder.start();

export const router = lithent.connect(createBrowserRouter, routes);
```

- Make the router with `lithent.connect(create, routes, options)`, after `recorder.start()`. The first loaders run while the router is being made.
- Pass `bridge` to record tools called on a `lithent/agent` bridge. Use `<ErrorBoundary onError={lithent.capture}>` for boundaries outside the router.
- Values never enter the tape: only names, states, times, masked paths and masked error messages. Keep secrets out of paths and out of the messages of your own errors.

Read `tape.adapterTraces.lithent.events` for `navigation`, `loader`, `clientLoader`, `action`, `clientAction`, `fetcher`, `blocked`, `scroll`, `agentAction` and `error` entries. `at - Date.parse(tape.startedAt)` is the time on the tape's own timeline (`t`). `done` is the order in which tasks finished: when a call that started earlier has the higher `done`, its response arrived late. No `result` means that it was still running. A navigation is `replaced` when a newer one or a redirect took over; the next `navigation` entry shows where it went. Loaders and actions that run on the server are not among these entries: look for the `fetch` of their data in `tape.events`.

**Fixing a race** (wrong or old text on the page, no error):

1. Replay the tape before changing code: `npx @axtape/core repro tape.json --url http://localhost:5173 --expect '#results=b' --json`. It must print `REPRODUCED`. This needs Chrome and `playwright-core` in the project.
2. Fix it. In a loader, stop when `request.signal.aborted` is true and return data instead of writing to a store. The router already ignores the results of a navigation that was replaced.
3. Replay again: it must print `FIXED`. Add `--export-test tests/race.spec.ts` to keep it as a Playwright test.

`REPLAYED` means that there was nothing to judge by, so pass `--expect`. `DIVERGED` proves nothing: read `divergedReason`.
