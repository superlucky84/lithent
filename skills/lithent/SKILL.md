---
name: lithent
title: Lithent Agent Skills
version: '{{VERSION}}'
description: AI agent skills for working with the Lithent library.
additional_materials:
  - constraints/
  - reference/
  - examples/
---

# Lithent Agent Skills

> Version: {{VERSION}}

This file provides AI agent skills for working with the Lithent library.

## Overview

Lithent is a lightweight (~4.9KB Brotli, minified UMD) JSX-based virtual DOM library with closure-based state management.

- **Lithent 2.0 Pipeline Golden Path (`@lithent/fp` + `fp-pack`)**: Linear vertical setup pipelines (*State → Behaviors → Derived → Effects → Actions → Guards → Render*) with zero manual parameter annotations, transactional AI drafts (`agentDraft` / `draftReview`), and 3-Layer AI-First CSS (`tokens.css` → `ui/` → `*.scoped.css`).
- **1.x Core Modes (fully interoperable)**: **Manual Mode** (`mount` + `renew()`) and **Light API Mode** (`lmount` + `lstate`/`lstore`).

## Lithent 2.0 Pipeline (Core-6 Golden Path)

90% of components need only six primitives from `@lithent/fp`: `component`, `withState`, `withDerived`, `withActions`, `withEffect`, `render`.

```tsx
import { pipe } from 'fp-pack';
import {
  component,
  withState,
  withDerived,
  withActions,
  withEffect,
  withGuard,
  render,
} from '@lithent/fp';
import { withPagination, withDebounce } from '@lithent/fp/behaviors';

const Catalog = component<{ items: string[] }>(init =>
  pipe(
    init,
    withState('query', ''),
    withDebounce('debouncedQuery', c => c.query.v, 150),
    withDerived('filtered', c =>
      c.props().items.filter(item =>
        item.toLowerCase().includes(c.debouncedQuery.v.toLowerCase())
      )
    ),
    withPagination({ items: c => c.filtered.v, pageSize: 10 }),
    withActions(c => ({
      setQuery: (next: string) => {
        c.query.v = next;
      },
    })),
    withEffect(
      c => {
        document.title = `Results (${c.filtered.v.length})`;
      },
      c => [c.filtered.v.length]
    ),
    withGuard(
      c => c.filtered.v.length === 0,
      () => <p>No matches.</p>
    ),
    render(c => (
      <section>
        <input
          value={c.query.v}
          onInput={(e: Event) =>
            c.actions.setQuery((e.target as HTMLInputElement).value)
          }
        />
        <ul>
          {c.pagination.pageItems.v.map(item => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      </section>
    ))
  )
);
```

- Inside setup steps, read live props via `c.props()`; pass direct initial values to `withState('key', init.props().initial)`.
- **Async boundary (`DC-7`)**: UI components use `withLatestTask('task')` + `c.task.run(signal => ..., { pending, success, error })` (no FIFO `queue` scheduler); server loaders/actions use `pipeAsyncSideEffect` + `pipeWithDeps` + `@lithent/router/fp` (`guardRedirect`, `guardStatus`, `parseSearchStep`, `requestPipeline`).
- **Transactional AI Drafts & Agent State (Pillar A, `DC-15`)**: `withState('key', init, { agent })` / `withStore('key', store, { agent })` for read-only exposure; `withStore(store, { agentDraft: true })` + `defineAction({ writes, params, run })` + `draftReview(c)` + `withInspection('name')` for transactional drafts.
- **Legacy Bridge (Pillar C)**: `getSharedAgentBridge({ document })` from `lithent/agent/shared` + `defineElement('my-el', Comp, { agent: { webmcp: true, exposeBridge: true, scopeId } })`.

See `reference/fp.md` for full `@lithent/fp`, behaviors, server pipelines, and transactional draft patterns.

## 3-Layer AI-First Styling (`*.scoped.css`)

1. **Layer 1 (`src/tokens.css`, `src/reset.css`)**: `@layer tokens { :root, :host { --color-*, --space-*, --radius-*, ... } }`.
2. **Layer 2 (`src/ui/`)**: Copy-owned typed layout primitives (`<Stack>`, `<Row>`, `<Grid>` + `Layout.scoped.css`).
3. **Layer 3 (`*.scoped.css`)**: Component-local CSS compiled by `@lithent/lithent-vite` + Lightning CSS to `:where([data-l-<hash>])` with 0B JS style runtime in Light DOM production builds.

- Attach scoped classes to intrinsic HTML elements in the importing file (not custom components like `<Stack>` or `<Link>`).
- Anchor `:global(...)` inside a scoped selector (`.prose :global(h2)`) for `innerHTML` or external widgets; avoid bare `:global(...)`.
- For Shadow DOM Custom Elements, set `lithentVitePlugin({ scopedCss: { shadow: 'only' | true } })` (`lithent/element/scoped`, strict CSP safe).
- Inspect the Design System Manifest via `npx lithent-router routes --json` or Dev MCP `lithent_get_design_system`. In dev mode, `@lithent/router/axtape` exports `resolveScopedCssSource` / `enrichLayoutAudit`.

See `reference/styling.md` for guardrails (`/* lithent-css-ignore */`), Shadow DOM adoption, and reverse mapping.

## Component Creation (1.x Core Modes)

### Manual Mode (mount)

```tsx
import { mount, render } from 'lithent';
import { state } from 'lithent/helper';

const Counter = mount<{ initial?: number }>((renew, props) => {
  const count = state(props.initial ?? 0, renew);

  return () => (
    <div>
      <p>Count: {count.value}</p>
      <button onClick={() => count.value++}>+1</button>
    </div>
  );
});

render(<Counter initial={10} />, document.getElementById('app')!);
```

### Light API Mode (lmount)

```tsx
import { lmount, render } from 'lithent';
import { lstate } from 'lithent/helper';

const Counter = lmount<{ initial?: number }>(props => {
  const count = lstate(props.initial ?? 0);

  return () => (
    <div>
      <p>Count: {count.value}</p>
      <button onClick={() => count.value++}>+1</button>
    </div>
  );
});

render(<Counter initial={10} />, document.getElementById('app')!);
```

## State Management

### State (Manual Mode)

```tsx
import { mount } from 'lithent';
import { state, computed, effect } from 'lithent/helper';

const Component = mount(renew => {
  const firstName = state('John', renew);
  const lastName = state('Doe', renew);

  // Derived value
  const fullName = computed(() => `${firstName.value} ${lastName.value}`);

  // Side effect
  effect(() => {
    console.log('Name changed:', fullName.value);
    return () => console.log('Cleanup');
  });

  return () => <p>{fullName.value}</p>;
});
```

### State (Light API Mode)

```tsx
import { lmount } from 'lithent';
import { lstate, computed, effect } from 'lithent/helper';

const Component = lmount(() => {
  const firstName = lstate('John');
  const lastName = lstate('Doe');

  const fullName = computed(() => `${firstName.value} ${lastName.value}`);

  effect(() => {
    console.log('Name changed:', fullName.value);
  });

  return () => <p>{fullName.value}</p>;
});
```

### Global Store

```tsx
// Manual Mode
import { store } from 'lithent/helper';
const userStore = store({ name: '', loggedIn: false });

const Component = mount(renew => {
  const user = userStore(renew);
  return () => <p>{user.name}</p>;
});

// Light API Mode
import { lstore } from 'lithent/helper';
const userStore = lstore({ name: '', loggedIn: false });

const Component = lmount(() => {
  const user = userStore();
  return () => <p>{user.name}</p>;
});
```

## Lifecycle Hooks

```tsx
import {
  mount,
  mountCallback,
  updateCallback,
  mountReadyCallback,
} from 'lithent';

const Component = mount(renew => {
  // After mount (return cleanup function for unmount)
  mountCallback(() => {
    console.log('Mounted');
    return () => console.log('Unmounted');
  });

  // Before each update
  updateCallback(() => {
    console.log('Will update');
  });

  // Right after the WDom is created, before DOM insertion
  mountReadyCallback(() => {
    console.log('Initial render done');
  });

  return () => <div>Hello</div>;
});
```

## DOM References

```tsx
import { mount, ref } from 'lithent';

const Component = mount(renew => {
  const inputRef = ref<HTMLInputElement | null>(null);

  const focusInput = () => inputRef.value?.focus();

  return () => (
    <div>
      <input ref={inputRef} type="text" />
      <button onClick={focusInput}>Focus</button>
    </div>
  );
});
```

## DOM Events

Event props register the original native callback. Changing its identity removes
the old callback and registers the new one, following native identity, dedup and
ordering rules. Keep stable handlers in the mounter when possible. For listener
options or independent registration, use `ref` and `mountCallback` with cleanup.
See [DOM events](reference/events.md) for dispatch timing and retained DOM.

## Context API

```tsx
// Manual Mode
import { mount } from 'lithent';
import { createContext } from 'lithent/helper';

const ThemeContext = createContext<{ theme: string }>();

const Provider = mount((renew, _props, children) => {
  return () => (
    <ThemeContext.Provider value={{ theme: 'dark' }}>
      {children}
    </ThemeContext.Provider>
  );
});

const Consumer = mount(renew => {
  const { theme } = ThemeContext.useContext(renew);
  return () => <p>{theme}</p>;
});

// Light API Mode
import { lmount } from 'lithent';
import { createLContext } from 'lithent/helper';

const ThemeContext = createLContext<{ theme: string }>();

const Consumer = lmount(() => {
  const { theme } = ThemeContext.useContext();
  return () => <p>{theme}</p>;
});
```

## Portal

```tsx
import { mount, portal } from 'lithent';

const Modal = mount((renew, props: { onClose: () => void }) => {
  return () =>
    portal(
      <div class="modal-overlay" onClick={props.onClose}>
        <div class="modal-content" onClick={e => e.stopPropagation()}>
          <h2>Modal</h2>
          <button onClick={props.onClose}>Close</button>
        </div>
      </div>,
      document.body
    );
});
```

## List Rendering

Always use `key` prop for lists:

```tsx
import { mount } from 'lithent';
import { state } from 'lithent/helper';

const TodoList = mount(renew => {
  const todos = state(
    [
      { id: 1, text: 'Learn Lithent', done: false },
      { id: 2, text: 'Build app', done: false },
    ],
    renew
  );

  const toggle = (id: number) => {
    todos.value = todos.value.map(t =>
      t.id === id ? { ...t, done: !t.done } : t
    );
  };

  return () => (
    <ul>
      {todos.value.map(todo => (
        <li key={todo.id} onClick={() => toggle(todo.id)}>
          {todo.text} {todo.done && '✓'}
        </li>
      ))}
    </ul>
  );
});
```

## SSR and Hydration

```tsx
// Server
import { renderToString } from 'lithent/ssr';
const html = renderToString(<App />);

// Client (hydrate existing DOM)
import { render } from 'lithent';
import { hydration } from 'lithent/ssr';
render(<App />, document.getElementById('app')!, hydration);
```

## FTags (No JSX)

```ts
import { fTags, fMount } from 'lithent/ftags';
import { state } from 'lithent/helper';

const { div, button, p } = fTags;

const Counter = fMount(renew => {
  const count = state(0, renew);
  return () =>
    div(
      {},
      p({}, `Count: ${count.value}`),
      button({ onClick: () => count.value++ }, '+1')
    );
});
```

## HTM (Tagged Templates)

```ts
import { lTag } from 'lithent/tag';
import { mount } from 'lithent';
import { state } from 'lithent/helper';

const html = lTag;

const Counter = mount(renew => {
  const count = state(0, renew);
  return () => html`
    <div>
      <p>Count: ${count.value}</p>
      <button onClick=${() => count.value++}>+1</button>
    </div>
  `;
});
```

## Performance

```tsx
import { cacheUpdate, nextTickRender } from 'lithent/helper';

// Batch multiple state updates into single render
cacheUpdate(() => {
  a.value = 1;
  b.value = 2;
  c.value = 3;
});

// Defer render to next tick
nextTickRender(() => {
  items.value = [...items.value, ...newItems];
});
```

## Children Handling

```tsx
import { mount } from 'lithent';
import { unwrapChildren } from 'lithent/helper';

const Card = mount((renew, props: { title: string }, children) => {
  return () => (
    <div class="card">
      <h3>{props.title}</h3>
      <div class="card-body">{unwrapChildren(children)}</div>
    </div>
  );
});

// Usage
<Card title="Title">
  <p>Content</p>
</Card>;
```

## Concurrent Rendering (optional)

Separate package `lithent-concurrent` for very large trees. Select the core with an
exact `/^lithent$/` bundler alias; keep `lithent/*` subpaths unchanged.

```tsx
import { mount, deferRender, whenIdle } from 'lithent-concurrent';

// Urgent input and heavy list must be different components.
let setQuery: (next: string) => void = () => {};

const HeavyList = mount(renew => {
  let query = '';
  setQuery = next =>
    deferRender(() => {
      query = next;
      renew();
    });
  return () => (
    <ul>
      {rows.map(row => (
        <li key={row.id}>
          {row.text}
          {query}
        </li>
      ))}
    </ul>
  );
});

// In an input handler: setQuery(value) is deferred; renew() is urgent.
await whenIdle(); // deferred renders committed (nextTick covers sync only)
```

See `reference/concurrent.md` for setup rules, helpers and lifecycle differences.

## Custom Elements (optional)

`lithent/element` registers a component as a standard Custom Element, for
widgets embedded in pages the user does not own (any framework or none).

```tsx
import { defineElement, emit } from 'lithent/element';

const PayButton = mount<{ amount?: number; host: HTMLElement }>(
  (_renew, props) => () => (
    <button onClick={() => emit(props.host, 'pay', props.amount)}>Pay</button>
  )
);
defineElement('pay-button', PayButton, { props: { amount: Number } });
// <pay-button amount="1000"></pay-button>
```

See `reference/element.md` for prop conversion, events, styles and lifecycle.

## AI agents (optional)

`lithent/agent` lets an AI agent call the same actions a person triggers and
read component state as JSON, through a bridge with JSON Schema tools.

```tsx
import { agentAction, agentState, AgentScope, createAgentBridge } from 'lithent/agent';

const Counter = mount(renew => {
  let count = 0;
  const add = agentAction({
    name: 'add_count',
    description: 'Add to the counter',
    params: { by: { type: Number, required: true } },
    run: ({ by }) => { count += by; renew(); return count; },
  });
  agentState('counter', () => ({ count }));
  return () => <button onClick={() => add({ by: 1 })}>{count}</button>;
});

const bridge = createAgentBridge();
render(<AgentScope bridge={bridge}><Counter /></AgentScope>, root);
await bridge.callTool('add_count', { by: 5 }); // { ok: true, value: 5 }
```

Declare in the mounter. Agents go through `callTool` (checked, optionally
confirmed); the returned function runs directly for UI handlers. See
`reference/agent.md` for scopes, names, confirmation and WebMCP.

## Generative UI widgets (optional)

`lithent/live` runs widget code a model wrote (no build, no JSX) in a sandboxed
iframe and exposes its actions and state through the same bridge.

```ts
import { mountLive } from 'lithent/live';
import { sandboxRuntimeCode } from 'lithent/live/runtime';

const handle = await mountLive({ code, container, runtimeCode: sandboxRuntimeCode });
await handle.bridge.callTool('set_filter', { status: 'done' });
```

Generated code is a function body that returns a component, uses `fTags` or
`lTag` (no JSX, no imports) and the injected `lmount`, `lstate`,
`agentAction`, `agentState`. See `reference/live.md` for the full convention,
`<lithent-live>`, errors with hints and the sandbox rules.

## Routing (optional)

`@lithent/router` is a separate package with React Router 8's route objects,
route modules and component names. Read functions (`useParams`,
`useNavigation`, …) are called once in setup and read with `.value`; route
components get `loaderData` as a prop (there is no `useLoaderData`).

```tsx
const router = createBrowserRouter([
  {
    path: '/',
    Component: Root,
    ErrorBoundary,
    children: [{ path: 'items/:id', Component: Item, loader }],
  },
]);
render(<RouterProvider router={router} />, root);
```

`npx lithent-router routes /items/1` prints the files behind a screen, and
`npx lithent-router routes <file>` the screens that use a file (0.10). Run it
before searching the project. `screenSize({ max: '45 kB' })` from
`@lithent/router/vite` stops a build in which a screen loads more than that, and
names the import behind it (0.11).

See `reference/router.md` for data mode, framework mode, SSR and the rules
that differ from React Router.

## Testing (optional)

`lithent/test` renders into the test document and waits for lithent's
renders. Queries and events come from `@testing-library/dom`.

```tsx
import { render, act } from 'lithent/test';
import { screen, fireEvent } from '@testing-library/dom';

render(<Counter />);
await act(() => fireEvent.click(screen.getByRole('button', { name: '+1' })));
expect(screen.getByText('count: 1')).toBeTruthy();
```

`renew()` draws in a microtask, so assert after `await act(...)`, not right
after the event. See `reference/test.md` for setup, cleanup and what `act`
waits for.

## Import Reference

```tsx
// 2.0 Pipeline & Behaviors
import {
  component,
  withState,
  withStore,
  withDerived,
  withActions,
  withMount,
  withEffect,
  withLatestTask,
  withCache,
  withGuard,
  defineAction,
  withInspection,
  draftReview,
  render as renderPipeline,
} from '@lithent/fp';
import {
  withPagination,
  withDebounce,
  withKeyboardShortcut,
} from '@lithent/fp/behaviors';
import {
  pipe,
  pipeAsyncSideEffect,
  pipeWithDeps,
  runPipeResult,
  SideEffect,
} from 'fp-pack';

// Core
import {
  mount,
  lmount,
  render,
  h,
  Fragment,
  portal,
  ref,
  nextTick,
  mountCallback,
  updateCallback,
  mountReadyCallback,
} from 'lithent';

// Helper
import {
  state,
  lstate, // Reactive state
  computed,
  effect, // Derived values & side effects
  store,
  lstore, // Global state
  createContext,
  createLContext, // Context API
  cacheUpdate,
  nextTickRender, // Performance
  unwrapChildren, // Utility
} from 'lithent/helper';

// Concurrent (optional package)
import { deferRender, whenIdle, hasPending } from 'lithent-concurrent';
import {
  deferred,
  ldeferred,
  hasPendingRender,
} from 'lithent-concurrent/helper';

// SSR
import { renderToString, hydration } from 'lithent/ssr';

// Custom Elements & Shadow DOM Scoped CSS
import { defineElement, emit } from 'lithent/element';

// AI agents, Legacy Shared Bridge & Router FP/Axtape
import {
  agentAction,
  agentState,
  AgentScope,
  createAgentBridge,
  useAgentBridge,
  connectWebMCP,
} from 'lithent/agent';
import { getSharedAgentBridge } from 'lithent/agent/shared';
import {
  guardRedirect,
  guardStatus,
  parseSearchStep,
  requestPipeline,
} from '@lithent/router/fp';
import {
  LithentAxtape,
  connectLithentAxtape,
  resolveScopedCssSource,
  enrichLayoutAudit,
} from '@lithent/router/axtape';
// Records production bugs for axtape
import { createLithentRecorder } from '@lithent/router/recorder';

// Generative UI widgets
import { mountLive, defineLiveElement } from 'lithent/live';
import { sandboxRuntimeCode } from 'lithent/live/runtime';
import { sandboxFpRuntimeCode } from 'lithent/live/runtime/fp';

// Tests (with @testing-library/dom for queries and events)
import { render, act, cleanup } from 'lithent/test';

// FTags
import { fTags, fFragment, fMount } from 'lithent/ftags';

// HTM
import { lTag } from 'lithent/tag';
```

## Additional materials (optional)

- `constraints/` (rules, mistakes, troubleshooting)
- `reference/` (fp, styling, props types, children types, lstore inference, events, concurrent, element, agent, axtape, live, test, router)
- `examples/` (quick examples)
