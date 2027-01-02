---
title: Lithent 2.0 Pipeline (@lithent/fp)
category: reference
version: '{{VERSION}}'
---

# Lithent 2.0 Pipeline (`@lithent/fp`)

`@lithent/fp` combines `lithent`, `fp-pack`, `state-ref`, and `lithent/agent` into a linear vertical setup pipeline with zero manual parameter type annotations across 6–15+ steps.

## Core-6 Golden Path

90% of components need only six primitives:
`component`, `withState`, `withDerived`, `withActions`, `withEffect`, `render`.

```tsx
import { pipe } from 'fp-pack';
import {
  component,
  withState,
  withDerived,
  withActions,
  withEffect,
  render,
} from '@lithent/fp';

export const Counter = component<{ initial?: number }>(init =>
  pipe(
    init,
    withState('count', init.props().initial ?? 0),
    withDerived('doubled', c => c.count.v * 2),
    withActions(c => ({
      inc: () => {
        c.count.v += 1;
      },
      reset: () => {
        c.count.v = c.props().initial ?? 0;
      },
    })),
    withEffect(
      c => {
        document.title = `Count: ${c.count.v}`;
      },
      c => [c.count.v]
    ),
    render((c, props) => (
      <div>
        <p>
          {c.count.v} (x2 = {c.doubled.v})
        </p>
        <button onClick={c.actions.inc}>+1</button>
        <button onClick={c.actions.reset}>Reset ({props.initial ?? 0})</button>
      </div>
    ))
  )
);
```

### Key Rules

- **Live props getter**: Inside setup steps (`withDerived`, `withActions`, `withEffect`), read current props via `c.props()`. In `render((c, props) => ...)`, use the second parameter `props`.
- **Direct initial values**: Pass a direct value to `withState('key', init.props().foo)`, not a factory callback.
- **Compile-time safety**: Duplicate context keys, reserved keys (`renew`, `props`, `children`, `scope`, `actions`), and duplicate action names fail TypeScript compilation.
- **Short-circuit rendering**: Use `withGuard((c, props) => cond, fallback)` before `render(...)` for loading/error/empty states instead of manual `pipeSideEffect` / `runPipeResult`.
- **Render memoization**: Use `withCache((c, props) => [c.count.v])` before `render(...)`.

## Async Boundary: UI vs Server (`DC-7`)

- **UI (latest-wins)**: Use `withLatestTask('search')` and call `c.search.run(signal => fetch(url, { signal }), { pending, success, error })`. Superseded runs and unmounts abort automatically. `@lithent/fp` deliberately does not ship an RxJS-style FIFO `queue` scheduler.
- **Server / Router**: Use `fp-pack` (`pipeAsyncSideEffect`, `pipeWithDeps`, `runPipeResult`) and `@lithent/router/fp` (`guardRedirect`, `guardStatus`, `parseSearchStep`, `requestPipeline`) inside route `loader`, `action`, and `middleware` exports.

```ts
import { pipeAsyncSideEffect, runPipeResult } from 'fp-pack';
import { guardStatus, parseSearchStep } from '@lithent/router/fp';
import type { LoaderFunctionArgs } from '@lithent/router';

export const loader = (args: LoaderFunctionArgs) =>
  pipeAsyncSideEffect(
    args,
    parseSearchStep(raw => ({ q: String(raw.q ?? '') })),
    guardStatus(ctx => !ctx.params.id, 400),
    async ctx => ({ id: ctx.params.id!, query: ctx.search.q })
  ).then(runPipeResult);
```

## Standard Horizontal Behaviors (`@lithent/fp/behaviors`)

Zero-wrapper closure behaviors with automatic `ctx.scope` cleanup:

- `withPagination({ items: c => c.filtered.v, pageSize: 10 })` (or custom key: `withPagination('ordersPage', { ... })`) — exposes `page`, `pageSize`, `totalItems`, `totalPages`, `pageItems`, `hasPrev`, `hasNext`, `next`, `prev`, `goTo`, `setPageSize`, `reset`. Automatically clamps `page` when filtered length shrinks.
- `withDebounce('debouncedQuery', c => c.query.v, 200)` — delays reactive propagation and clears pending timers on unmount.
- `withKeyboardShortcut('mod+k', c => c.actions.open(), { preventDefault: true, enabled: c => !c.disabled.v })` — ignores editable inputs by default and removes listeners on unmount.

## Unified AI Bridge & Transactional Drafts (Pillar A)

```tsx
import { createStore } from 'state-ref';
import { pipe, SideEffect } from 'fp-pack';
import {
  component,
  withStore,
  withActions,
  defineAction,
  withInspection,
  draftReview,
  render,
} from '@lithent/fp';

const cartStore = createStore({ qty: 1, note: '' });

export const Cart = component(init =>
  pipe(
    init,
    withStore(cartStore, { agentDraft: true }),
    withActions(c => ({
      setQty: defineAction({
        description: 'Update cart quantity',
        writes: ['store.qty'],
        params: { qty: { type: Number, required: true } },
        run: ({ qty }) => {
          if (qty < 1) return SideEffect.of(() => 'Invalid qty', 'validation');
          c.store.qty.value = qty;
          return { qty };
        },
      }),
    })),
    withInspection('cart'),
    render(c => (
      <section>
        <p>Qty: {c.store.qty.value}</p>
        <button onClick={() => c.actions.setQty({ qty: c.store.qty.value + 1 })}>
          +1 (immediate for humans)
        </button>
        {draftReview(c)}
      </section>
    ))
  )
);
```

- Human clicks invoke `c.actions.setQty(...)` directly on the live store.
- AI agents calling `bridge.callTool('setQty', ...)` execute inside a `state-ref/draft` transaction: undeclared writes, thrown errors, or returned `SideEffect` values roll back with zero live mutation; valid proposals render inline diffs with `Apply` / `Partial Apply` / `Discard` and conflict detection.
- `withState('key', initial, { agent: 'tool_state_name' })` and `withStore('key', store, { agent: 'store_state_name' })` (`DC-15`) expose read-only state; `withInspection('name')` publishes structural metadata only.

## Legacy Bridge & Drop-in Micro-Widgets (Pillar C)

- Use `getSharedAgentBridge({ document })` from `lithent/agent/shared` to unify legacy page actions (`bridge.registerAction(...)`) and `<lithent-element>` widgets on one document-scoped WebMCP catalog.
- Never call `getSharedAgentBridge()` as an SSR singleton.
- Configure `defineElement('my-widget', Widget, { agent: { webmcp: true, exposeBridge: true, scopeId: 'cart' } })` for automatic mount/unmount/document-adoption lifecycle handling.
