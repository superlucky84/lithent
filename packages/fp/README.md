# @lithent/fp

Pipeline-first component authoring primitives for [Lithent](https://superlucky84.github.io/lithent) powered by [`fp-pack`](https://superlucky84.github.io/fp-pack/).

## Installation

```bash
pnpm add lithent @lithent/fp fp-pack
```

## Quick Start

```tsx
import { h } from 'lithent';
import { pipe } from 'fp-pack';
import {
  component,
  withState,
  withDerived,
  withActions,
  withLatestTask,
  withMount,
  withCache,
  render,
  withGuard,
} from '@lithent/fp';

interface User {
  id: string;
  name: string;
}

export const UserSearch = component<{ orgId: string }>(init =>
  pipe(
    init,
    withState('query', ''),
    withState('users', [] as User[]),
    withState('loading', false),
    withLatestTask('search'),
    withDerived('filtered', c =>
      c.users.v.filter(u =>
        u.name.toLowerCase().includes(c.query.v.toLowerCase())
      )
    ),
    withActions(c => ({
      setQuery: (q: string) => {
        c.query.v = q;
      },
      reload: () =>
        c.search.run(
          async signal => {
            const res = await fetch(`/api/${c.props().orgId}/users`, {
              signal,
            });
            return (await res.json()) as User[];
          },
          {
            pending: p => {
              c.loading.v = p;
            },
            success: list => {
              c.users.v = list;
            },
          }
        ),
    })),
    withMount(c => {
      void c.actions.reload();
    }),
    withCache((c, props) => [props.orgId, c.query.v, c.loading.v, c.users.v]),
    withGuard(
      c => c.loading.v,
      () => <p>Loading...</p>
    ),
    render((c, props) => (
      <section data-org={props.orgId}>
        <input
          value={c.query.v}
          onInput={(e: Event) =>
            c.actions.setQuery((e.target as HTMLInputElement).value)
          }
        />
        {c.filtered.v.length === 0 && <p>No users</p>}
        <ul>
          {c.filtered.v.map(user => (
            <li key={user.id}>{user.name}</li>
          ))}
        </ul>
      </section>
    ))
  )
);
```

## Core Primitives (`@lithent/fp`)

- `component(setup, options?)` — Wraps Lithent `mount` with `init.renew`, fresh `init.props()`, `init.children`, and auto-disposed `init.scope` (`useOwnerScope`).
- `withState(key, initialValue)` — Adds reactive `State<V>` bound to `ctx.renew`.
- `withStore(key, storeOrLStore, options?)` — Subscribes `store()` or `lstore()` with optional selective `observe`.
- `withDerived(key, compute)` — Adds read-only `Computed<V>`.
- `withActions(factory)` — Attaches or merges typed `ctx.actions` with compile-time duplicate action key checks.
- `withMount(fn)` — Registers mount callback (and optional unmount cleanup).
- `withEffect(fn, deps?)` — Registers reactive effect with returned cleanup on re-run and unmount.
- `withLatestTask(key)` — Attaches a `LatestTask` bound to `ctx.scope` (`createLatestTask`).
- `withCache(deps)` — Memoizes downstream `render` output (including falsy values) using `Object.is` dependency checks.
- `render(view)` — Terminal step returning the Lithent updater.
- `guard(predicate, fallback, label?)` — `fp-pack` `SideEffect` guard for `pipeSideEffect` + `runPipeResult`.

## Reusable Horizontal Behaviors (`@lithent/fp/behaviors`)

- `withPagination({ items, pageSize?, initialPage? })` / `withPagination(key, options)` — Zero-HOC pagination state, auto-clamped page, and navigation actions.
- `withDebounce(key, source, delayMs)` — Debounced `Computed<V>` with automatic timer cleanup on change and unmount.
- `withKeyboardShortcut(combo, handler, options?)` — SSR-safe `keydown` listener with modifier combos (`mod+k`, `ctrl+shift+p`, `Escape`) and automatic cleanup.

## Agent actions and approval

Use `withGuard(predicate, fallback)` before `render` for an ordered, first-match
fallback. Both functions receive the context and current props. Guards run even
when `withCache` would reuse the normal view.

Publish a local field with `withState('count', 0, { agent: 'count' })`.
Only handlers marked with `defineAction` become tools. The nearest
`AgentScope` supplies the bridge. Connect that bridge to WebMCP as usual.
`confirm: true` asks the bridge for permission before a tool runs. A direct
button click calls the same handler without that prompt.

For reviewable changes, install `state-ref@^3.6.0` and bind one draft root
before declaring actions. The short form `withStore(watch, { agentDraft: true })`
uses the key `store` and paths like `store.quantity`.

```tsx
import { pipe } from 'fp-pack';
import { createStore } from 'state-ref';
import {
  component,
  defineAction,
  draftReview,
  render,
  withActions,
  withInspection,
  withStore,
} from '@lithent/fp';

const watch = createStore({ quantity: 1 });
const Cart = component(init =>
  pipe(
    init,
    withStore('cart', watch, { agentDraft: true, agent: 'cart' }),
    withInspection('cart_structure'),
    withActions(c => ({
      add: defineAction({
        description: 'Add items to the cart',
        params: { amount: { type: Number, required: true } },
        writes: ['cart.quantity'],
        run: ({ amount }) => (c.cart.quantity.value += amount),
      }),
    })),
    render(c => (
      <div>
        <button onClick={() => c.actions.add({ amount: 1 })}>
          Add one ({c.cart.quantity.value})
        </button>
        {draftReview(c)}
      </div>
    ))
  )
);
```

`bridge.getState()` includes the committed cart and the opt-in structure
(state keys, store keys, action names and declared writes). Calling
`bridge.callTool('add', { amount: 2 })` returns a pending result with paths.
Apply commits the proposal, Partial Apply commits checked fields and discards
the rest, and Discard drops it. A conflict blocks approval of that field.
Selections survive redraws. When the live store matches every proposed edit,
the review closes automatically. Cached views track the proposal and conflicts
even when the committed values in the cache key stay unchanged.
Only one proposal can be running or awaiting review per component.

Action factories and derived fields declared after the draft store are bound
to the same isolated ref for each tool invocation.
Keep factories pure and access the draft through the supplied context.
Write paths match whole segments and descendants. An undeclared change,
thrown error or returned `SideEffect` discards the draft. Only the bound
state-ref tree is transactional. Local fields, captured references, network
calls and external effects cannot be rolled back. Enforce authorization on
the server. Keep approval controls in trusted UI outside generated code.
