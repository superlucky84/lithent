# @lithent/fp

Pipeline-first component authoring primitives for [Lithent](https://superlucky84.github.io/lithent) powered by [`fp-pack`](https://superlucky84.github.io/fp-pack/).

## Installation

```bash
pnpm add lithent @lithent/fp fp-pack
```

## Quick Start

```tsx
import { h } from 'lithent';
import { pipe, pipeSideEffect, runPipeResult } from 'fp-pack';
import {
  component,
  withState,
  withDerived,
  withActions,
  withLatestTask,
  withMount,
  withCache,
  render,
  guard,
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
      c.users.v.filter(u => u.name.toLowerCase().includes(c.query.v.toLowerCase()))
    ),
    withActions(c => ({
      setQuery: (q: string) => {
        c.query.v = q;
      },
      reload: () =>
        c.search.run(
          async signal => {
            const res = await fetch(`/api/${c.props().orgId}/users`, { signal });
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
    withCache(c => [c.query.v, c.loading.v, c.users.v]),
    render((c, props) =>
      runPipeResult(
        pipeSideEffect(
          { c, props },
          guard(({ c }) => c.loading.v, () => <p>Loading...</p>),
          guard(({ c }) => c.filtered.v.length === 0, () => <p>No users</p>),
          ({ c, props }) => (
            <section data-org={props.orgId}>
              <input
                value={c.query.v}
                onInput={(e: Event) =>
                  c.actions.setQuery((e.target as HTMLInputElement).value)
                }
              />
              <ul>
                {c.filtered.v.map(user => (
                  <li key={user.id}>{user.name}</li>
                ))}
              </ul>
            </section>
          )
        )
      )
    )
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
