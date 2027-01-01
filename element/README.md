# lithent/element

Register a lithent component as a standard Custom Element and embed it in any
page — plain HTML, server-rendered templates, React, Vue — with a script and a
tag. Ships inside the `lithent` package (since 1.23.0); about 1 KB brotli on top of
the core.

**📖 Guide with a live demo:** [English](https://superlucky84.github.io/lithent/#/guide/element) · [한국어](https://superlucky84.github.io/lithent/#/ko/guide/element)

```tsx
import { mount } from 'lithent';
import { defineElement, emit } from 'lithent/element';

const PayButton = mount<{ amount?: number; host: HTMLElement }>(
  (_renew, props) => () => (
    <button onClick={() => emit(props.host, 'pay', { amount: props.amount })}>
      Pay {props.amount}
    </button>
  )
);

defineElement('pay-button', PayButton, {
  props: { amount: Number },
  styles: ['button { background: var(--pay-color, #0064ff); color: white; }'],
});
```

```html
<script src="https://cdn.jsdelivr.net/npm/lithent/dist/lithent.umd.js"></script>
<script src="https://cdn.jsdelivr.net/npm/lithent/element/dist/lithentElement.umd.js"></script>
<!-- your widget script, using window.lithent and window.lithentElement -->

<pay-button amount="1000"></pay-button>
```

## At a glance

|           |                                                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------ |
| Props     | `String`, `Number`, `Boolean`, `Object` — kebab-case attributes (converted) and properties (as is)                       |
| Events    | `props.host` + `emit(host, name, detail, init?)` — bubbling, composed, cancelable by default; or dispatch your own event |
| Styles    | Open shadow root by default; `styles` shared through one adopted sheet; theme with CSS variables and `::part()`          |
| Children  | `<slot>` in shadow mode; `shadow: false` renders into the element itself                                                 |
| Lifecycle | Moves keep state; removal unmounts after a microtask; `undefined` without `customElements` (SSR)                         |
| Cores     | Base and `lithent-concurrent`                                                                                            |

## Hand-test playground

A cat café page that hosts the widget, with ten numbered steps (upgrade,
attributes, batched renders, object properties, events, CSS isolation, slots,
moves, remove/re-add, duplicate definition) and automatic ✅/❌ checks:

```bash
pnpm playground:element   # builds the cores, the element and the playground
open element/playground/dist/playground.html            # base core, no server needed
open element/playground/dist/playground-concurrent.html # concurrent core
```

Sources: `element/playground/`. The playground is also built by
`pnpm build:element` and walked through by `e2e/element.spec.ts`.

Design notes and test records: [docs/element](../docs/element/).

## Agent-enabled elements

```ts
import { defineElement } from 'lithent/element';

defineElement('cart-review', Cart, {
  agent: {
    webmcp: true,
    exposeBridge: true,
    scopeId: host => host.id,
  },
});
```

With `agent`, each new mount waits asynchronously for `lithent/agent/shared`
and renders inside an `AgentScope`. Use a bundler or an import
map resolving the shared entry and its dependencies. A single-file IIFE
bundler can inline the optional code. Without `agent`, mounting stays
synchronous.

- Assign a unique ID before attaching the example. A string or callback can
  provide a scope using letters, numbers, underscores and hyphens. Omit it
  to allocate a new scope per mount. An action named `add` under `order1`
  registers as `order1__add`. State uses the same convention.
- Both flags default to false. `webmcp` publishes the widget's declarations
  on the [page bridge](../agent/README.md#a-shared-bridge-for-a-page).
  `exposeBridge` exposes the local bridge as `element.agentBridge` while
  mounted. Wait for mounting before accessing it. That property is reserved
  when exposed.
- A move within the document keeps the scope. Removal releases the tools,
  states, pending approval dialogs and exposed property after a microtask.
  A replacement can reuse that scope in the same task. Moving the element
  to another document immediately releases its old scope and mounts a fresh
  instance in the destination. An explicit bridge on a declaration still
  overrides the scope.
- Listen for `agent-error` before connecting the element. The event bubbles
  across shadow roots and carries the error in `detail`. A failed module load,
  reserved property or duplicate scope prevents mounting. A name collision
  during publication leaves the conflicting declaration available only on
  the local bridge and preserves the existing page registration.

## Auto-scoped CSS in Shadow DOM (`lithent/element/scoped`)

When compiling `*.scoped.css` components with `@lithent/lithent-vite` using
`scopedCss: { shadow: true | 'only' }`, Vite emits lazy sheet references that
call `lithent/element/scoped` (`adoptScopedStyle`, `createScopeRef`,
`mergeScopeRef`, `withScopeRef`). Each stylesheet is constructed once and
adopted into the enclosing `ShadowRoot` (`adoptedStyleSheets`, with a
`<style data-lithent-scoped>` fallback) via `el.getRootNode()` on mount —
including for conditional/lazy children and closed shadow roots. Standard Light
DOM builds never import `lithent/element/scoped` (0 B runtime overhead).
