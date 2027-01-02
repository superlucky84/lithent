<img src="./lithentDocs/public/lithent.png" alt="Lithent" height="60" align="left" style="margin-right: 10px;" />

# Lithent &nbsp; [![CI](https://github.com/superlucky84/lithent/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/superlucky84/lithent/actions/workflows/ci.yml) [![npm version](https://img.shields.io/npm/v/lithent.svg)](https://www.npmjs.com/package/lithent) [![Bundle Size](https://img.shields.io/bundlephobia/minzip/lithent)](https://bundlephobia.com/package/lithent) [![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue.svg)](https://www.typescriptlang.org/)

<br clear="left"/>

**Lithent 2.0 is a lightweight, predictable UI library built for both humans and AI agents — pairing a ~4.9KB closure core with Pipeline-First authoring (`@lithent/fp`), transactional agent guardrails, and zero-runtime scoped CSS.**

It trims away unnecessary magic so UI code stays explicit, composable, and easy to reason about — while remaining 100% interoperable with Lithent 1.x `mount`/`lmount` components and adding **0 bytes** to the core runtime.

<br />

<div align="left">

### 🚀 [Get Started](https://superlucky84.github.io/lithent/#/guide/quick-start) · 🧬 [2.0 Pipeline](https://superlucky84.github.io/lithent/#/guide/pipeline) · 🎨 [3-Layer CSS](https://superlucky84.github.io/lithent/#/guide/scoped-css) · 📖 [Documentation](https://superlucky84.github.io/lithent/#/) · 💡 [Examples](https://superlucky84.github.io/lithent/#/examples/1) · ▶️ [Try it online](https://stackblitz.com/github/superlucky84/lithent/tree/main/createLithent/basic)

</div>

<br />

## Why Lithent?

**Lightweight DOM manipulation without the framework weight.** The ~4.9KB Brotli core (minified UMD) drives complete UIs. Need pipeline composition, transactional AI agent workflows, full-stack SSR routing, or zero-runtime scoped CSS? Opt into modular packages like expansion packs instead of adopting a monolithic stack.

Bring in only what you need — let the stack scale from a single `<script>` widget to a full-stack SSR app.

**Design philosophy:**

- **Small, Untouched Core** — ~4.9KB Brotli core (`4,894 B`, 0B growth in 2.0) with optional extensions
- **Closure & Pipeline State** — Explicit JavaScript closures or linear `@lithent/fp` pipelines with zero-annotation TypeScript inference
- **Human + AI Native** — Share one closure between human UI and WebMCP agents, with `state-ref/draft` transactional review and rollback
- **Zero-Runtime 3-Layer CSS** — Standard CSS tokens + copy-owned layout primitives + `*.scoped.css` (0B JS runtime in Light DOM, strict-CSP `adoptedStyleSheets` in Shadow DOM)
- **Progressive Enhancement** — From static HTML and legacy Custom Elements to full-stack SSR/SSG

### How it compares

|                                        | Lithent 2.0                                                   | Preact                           | React                                |
| -------------------------------------- | ------------------------------------------------------------- | -------------------------------- | ------------------------------------ |
| Core size (Brotli)                     | ~4.9KB (`4,894 B`)                                            | ~4.5KB                           | ~94KB (`react` + `react-dom/client`) |
| Component state                        | Closures or `@lithent/fp` pipelines                           | Hooks (or Signals)               | Hooks                                |
| Rules of hooks                         | None                                                          | When using hooks                 | Yes                                  |
| Updates                                | Manual `renew()`, reactive helpers, or `@lithent/fp`          | Automatic                        | Automatic                            |
| Zero-runtime scoped CSS                | Built into `@lithent/lithent-vite` (`*.scoped.css`, 0B Light) | External                         | External                             |
| Transactional AI agent bridge          | Built in (`lithent/agent`, `@lithent/fp` `agentDraft`)        | External                         | External                             |
| No-build templates                     | Included (`lithent/ftags`, `lithent/tag`)                     | Separate `htm` package           | Not built in                         |
| Export a component as a Custom Element | Included (`lithent/element`, 1KB + `adoptedStyleSheets`)      | Separate `preact-custom-element` | Not built in                         |

<sub>Sizes are the minified production builds compressed with Node's default Brotli settings (`lithent` UMD, Preact 11.2.0, React 19.3.1; `lithent` core `src/` is unchanged in 2.0.0 at 4,894 B Brotli). Lithent is in the same weight class as Preact; it differs in the component model and built-in agent/styling workflow, not in core size.</sub>

### Benchmark

In the official [js-framework-benchmark](https://krausest.github.io/js-framework-benchmark/2026/chrome158.html) results (Chrome 158, keyed implementations), Lithent sits with Lit, Vue and Preact and well ahead of React:

| Implementation          | CPU score (lower is faster) | First paint (ms) | Transfer size (kB, compressed) |
| ----------------------- | --------------------------: | ---------------: | -----------------------------: |
| **Lithent 1.25.9**      |                    **1.28** |         **52.4** |                        **5.9** |
| Lit 3.2.0               |                        1.27 |             58.6 |                            7.3 |
| Vue 3.5.39              |                        1.29 |             94.8 |                           23.3 |
| Preact 11.0.0 (classes) |                        1.31 |             53.1 |                            6.2 |
| React 19.2.0 (hooks)    |                        1.55 |            228.9 |                           51.4 |

<sub>The CPU score is the weighted geometric mean the results page shows: how much slower than the fastest implementation, averaged over the nine CPU benchmarks. Lithent ranks 96th of 214 keyed implementations. First paint and size are medians of the published samples for each benchmark app. The Lithent entry carries note [#1261](https://github.com/krausest/js-framework-benchmark/issues/1261) (manual caching of (v)dom nodes) because its rows use `cacheUpdate`. Checked on 2026-11-23. Lithent 2.0.0 makes 0 lines of changes to `src/` and `lithentConcurrent/src/`.</sub>

<br />

## Quick start

### Create a new project

```bash
npx create-lithent@latest
```

Pick a project name and template — all templates ship ready for Lithent 2.0:

- **`express`** — Full-stack SSR app (`@lithent/router` + `@lithent/fp` + 3-Layer CSS)
- **`basic`** — Client-side SPA (`@lithent/fp` + 3-Layer CSS)
- **`widget`** — Embeddable Shadow DOM Custom Element (`lithent/element` + `adoptedStyleSheets`)
- **`legacy-bridge`** — Plain non-Lithent host page + `<lithent-element>` sharing one WebMCP bridge and `state-ref` store
- **`agent-app`** — SSR task app with Dev MCP, route agents, and `axtape` inspection

### Install via npm

```bash
# Core library
npm install lithent

# Optional 2.0 Pipeline-First authoring
npm install @lithent/fp fp-pack
```

### Use directly from a CDN

```html
<script src="https://cdn.jsdelivr.net/npm/lithent/dist/lithent.umd.js"></script>
<script src="https://cdn.jsdelivr.net/npm/lithent/ftags/dist/lithentFTags.umd.js"></script>
<!-- Custom Elements (optional) -->
<script src="https://cdn.jsdelivr.net/npm/lithent/element/dist/lithentElement.umd.js"></script>
```

> **[📦 View all available CDN URLs](https://superlucky84.github.io/lithent/#/guide/quick-start)**

<br />

## Three ways to build components

Lithent 2.0 lets you freely mix all three styles in the same component tree.

### 1. Pipeline-First (`@lithent/fp`, Recommended for 2.0)

Linear top-to-bottom pipelines powered by `fp-pack` with zero manual parameter annotations, compile-time duplicate/reserved key checks, and reusable horizontal behaviors (`@lithent/fp/behaviors`):

```tsx
import { pipe } from 'fp-pack';
import {
  component,
  withState,
  withDerived,
  withActions,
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
    })),
    render(c => (
      <button onClick={c.actions.inc}>
        {c.count.v} (×2 = {c.doubled.v})
      </button>
    ))
  )
);
```

### 2. Light API Mode (`lmount`) — Automatic reactivity

```tsx
import { lmount } from 'lithent';
import { lstate } from 'lithent/helper';

const Counter = lmount(() => {
  const count = lstate(0);
  return () => <button onClick={() => count.value++}>{count.value}</button>;
});
```

### 3. Manual Mode (`mount`) — Explicit control with `renew()`

```tsx
import { mount } from 'lithent';

const Counter = mount(renew => {
  let count = 0;
  return () => (
    <button
      onClick={() => {
        count++;
        renew();
      }}
    >
      {count}
    </button>
  );
});
```

> **[🧬 2.0 Pipeline guide](https://superlucky84.github.io/lithent/#/guide/pipeline)** · **[📚 Component patterns (`mount` / `lmount`)](https://superlucky84.github.io/lithent/#/guide/mounter)**

<br />

## Key features

### Zero-Runtime 3-Layer Scoped CSS

Standard CSS with build-time scoping and AI-inspectable design tokens — **0 bytes of style JS runtime** in Light DOM production builds:

1. **Layer 1 (`src/tokens.css`)**: Semantic CSS custom properties (`--color-*`, `--space-*`, `--radius-*`) that inherit naturally across Light DOM, Shadow DOM, and `lithent/live`.
2. **Layer 2 (`src/ui/`)**: Copy-owned typed layout primitives (`<Stack>`, `<Row>`, `<Grid>`) living in your own repository.
3. **Layer 3 (`*.scoped.css`)**: Side-effect `import './Card.scoped.css'` compiled with Lightning CSS to zero-specificity `:where([data-l-<hash>])`, with `:global(...)` escape hatches, Shadow DOM `adoptedStyleSheets` (`lithent/element/scoped`), Design System Manifest (`lithent-router routes --json` & Dev MCP `lithent_get_design_system`), `ax-dx` static CSS guardrails, and dev-only `layoutAudit` source reverse mapping.

```tsx
import './Card.scoped.css';
import { Stack } from '../ui/Layout';

export const Card = ({ title, body }: { title: string; body: string }) => (
  <article class="card">
    <Stack gap="sm">
      <h2 class="title">{title}</h2>
      <p>{body}</p>
    </Stack>
  </article>
);
```

> **[🎨 3-Layer Scoped CSS guide](https://superlucky84.github.io/lithent/#/guide/scoped-css)**

### Transactional AI Agents, Shared WebMCP Bridge & Generative UI

- **Transactional Agent Drafts (`@lithent/fp`)**: Bind a `state-ref` store with `withStore('cart', watch, { agentDraft: true })` and declare `defineAction({ writes: ['cart.quantity'], run })`. Human UI clicks update live immediately; AI agent calls run inside an isolated `state-ref/draft` transaction with inline diff, conflict detection, automatic rollback on out-of-scope writes or `SideEffect`, and 1-click `Apply` / `Partial Apply` / `Discard` via `{draftReview(c)}`.
- **Shared Bridge for Legacy Apps & Micro-Widgets (`lithent/agent/shared`, `lithent/element`)**: `getSharedAgentBridge({ document })` and `defineElement('my-widget', Comp, { agent: { webmcp: true } })` unify legacy non-Lithent pages and Shadow DOM widgets under one document-scoped WebMCP bridge.
- **Sandboxed Generative UI (`lithent/live`)**: Run LLM-generated `{ code, styles }` widgets with no build step in a sandboxed iframe (`lithent/live/runtime` or 2.0 `lithent/live/runtime/fp`), and promote reviewed widgets directly to SSR routes + `*.scoped.css`.
- **Bundled AI Skills**: Ships `dist/skills/lithent` and [`lithent-agent-addon.md`](./lithent-agent-addon.md) so coding agents follow 2.0 pipelines, 3-Layer CSS, and `ax-dx` guardrails automatically.

```tsx
import { pipe } from 'fp-pack';
import { createStore } from 'state-ref';
import {
  component,
  withStore,
  withActions,
  defineAction,
  draftReview,
  render,
} from '@lithent/fp';

const watch = createStore({ quantity: 1 });

export const Cart = component(init =>
  pipe(
    init,
    withStore('cart', watch, { agentDraft: true, agent: 'cart' }),
    withActions(c => ({
      add: defineAction({
        description: 'Add items to the cart',
        params: { amount: { type: Number, required: true } },
        writes: ['cart.quantity'],
        run: ({ amount }) => {
          c.cart.quantity.value += amount;
        },
      }),
    })),
    render(c => (
      <div>
        <button onClick={() => c.actions.add({ amount: 1 })}>
          Qty: {c.cart.quantity.value}
        </button>
        {draftReview(c)}
      </div>
    ))
  )
);
```

> **[🤖 Agent-Native guide](https://superlucky84.github.io/lithent/#/guide/agent-native)** · **[✨ Generative UI guide](https://superlucky84.github.io/lithent/#/guide/live)** · **[🧭 AI Agent Guide](https://superlucky84.github.io/lithent/#/guide/agent-guide)**

### Full-Stack Routing & SSR Pipelines

- **`@lithent/router` & `@lithent/router/fp`**: Nested routes, loaders, actions and forms, `useFetcher`, middleware, opt-in `requestPipeline` (`guardRedirect`, `guardStatus`, `parseSearchStep` powered by `fp-pack` `pipeAsyncSideEffect` + `pipeWithDeps`), route typegen (`+types`), per-route `*.scoped.css` chunking, `screenSize()` Brotli build budgets, `lithent-router routes --json` Design System Manifest, SSR, and SSG. Works on both cores.

> **[🧭 Router guide](https://superlucky84.github.io/lithent/#/guide/router)**

### Custom Elements (`lithent/element`)

- Register any Lithent component as a standard Custom Element and embed it in plain HTML, server templates, React, or Vue. Supports Shadow DOM `adoptedStyleSheets` (`lithent/element/scoped`), attribute/property props, DOM events, and optional `agent` WebMCP wiring — **1KB** on top of core.

```js
import { defineElement } from 'lithent/element';

defineElement('pay-button', PayButton, {
  props: { amount: Number },
  agent: { webmcp: true },
});
// <pay-button amount="1000"></pay-button>
```

> **[🧩 Custom Elements guide](https://superlucky84.github.io/lithent/#/guide/element)**

### Core, Helpers & Template Options

- **Core (`lithent`)**: `mount` / `lmount`, `portal`, lifecycle hooks (`mountCallback`, `updateCallback`, `mountReadyCallback`), `ref`, `Fragment`, `nextTick`.
- **Helpers (`lithent/helper`)**: `state` / `lstate`, `computed`, `effect`, `store` / `lstore`, `context` / `lcontext`, `cacheUpdate`, `ErrorBoundary`.
- **Templates**: **JSX/TSX** (Vite plugin), **FTags** (`lithent/ftags`, no build step), **HTM** (`lithent/tag`), or custom template strings.

Event props such as `onClick` register native listeners directly; see the [DOM event contract](skills/lithent/reference/events.md) for listener options.

<br />

## Ecosystem

| Package                                                                             | Description                                                                                                                                                                                       |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [lithent](https://www.npmjs.com/package/lithent)                                    | Core library (`4,894 B` Brotli, minified UMD, 0B growth in 2.0)                                                                                                                                   |
| [@lithent/fp](./packages/fp/README.md)                                              | 2.0 Pipeline-first component authoring, `@lithent/fp/behaviors`, and transactional `state-ref/draft` agent guardrails                                                                             |
| [lithent/helper](https://www.npmjs.com/package/lithent)                             | Reactive state helpers, stores, context, and `ErrorBoundary`                                                                                                                                      |
| [lithent/ssr](./ssr/README.md)                                                      | Server-side rendering and hydration                                                                                                                                                               |
| [lithent/ftags](https://www.npmjs.com/package/lithent)                              | Function-style tag API (no build step)                                                                                                                                                            |
| [lithent/tag](https://www.npmjs.com/package/lithent)                                | HTM tagged template literal support                                                                                                                                                               |
| [lithent/element](./element/README.md)                                              | Custom Elements with optional `agent` wiring & `lithent/element/scoped` Shadow DOM `adoptedStyleSheets` ([guide](https://superlucky84.github.io/lithent/#/guide/element))                         |
| [lithent/test](./test/README.md)                                                    | Render, wait for, and clean up components in tests ([guide](https://superlucky84.github.io/lithent/#/guide/testing))                                                                              |
| [lithent/agent](./agent/README.md)                                                  | Component agent bridge + `lithent/agent/shared` document-scoped WebMCP bridge ([guide](https://superlucky84.github.io/lithent/#/guide/agent-native))                                              |
| [lithent/live](./live/README.md)                                                    | Sandboxed LLM-generated widgets (`lithent/live/runtime` & `lithent/live/runtime/fp`) ([guide](https://superlucky84.github.io/lithent/#/guide/live))                                               |
| [lithent-concurrent](./lithentConcurrent/README.md)                                 | Separate core with priority scheduling and interruptible low-priority builds (`6,983 B` Brotli)                                                                                                   |
| [lithent-concurrent/helper](./lithentConcurrent/README.md#lithent-concurrenthelper) | Deferred state and component-local pending queries                                                                                                                                                |
| [@lithent/router](./packages/router/README.md)                                      | Nested routes, `@lithent/router/fp` SSR pipelines, Design System Manifest, `screenSize()`, `./axtape` reverse mapping, SSR & SSG ([guide](https://superlucky84.github.io/lithent/#/guide/router)) |
| [@lithent/lithent-vite](./packages/lithentVite/README.md)                           | Vite plugin with JSX/TSX HMR, `*.scoped.css` compilation, Dev MCP (`lithent_get_design_system`), and `ax-dx` CSS guardrails                                                                       |
| [@lithent/lithent-mdx](./packages/lithentMdx/README.md)                             | MDX plugin for Vite                                                                                                                                                                               |
| [@lithent/lithent-template-vite](./packages/lithentTemplateVite/README.md)          | `.ltsx` template syntax Vite plugin                                                                                                                                                               |
| [create-lithent](https://www.npmjs.com/package/create-lithent)                      | Project scaffolding CLI (`express`, `basic`, `widget`, `legacy-bridge`, `agent-app`)                                                                                                              |

Low-level toolchain parsers published for custom integrations:
[@lithent/hmr-parser](./packages/hmrParser/README.md) and
[@lithent/lithent-template-parser](./packages/lithentTemplateParser/README.md).

For expensive component trees, `lithent-concurrent` adds interruptible,
priority-scheduled rendering as a separate core you select with a bundler
alias. See the [concurrent rendering guide](https://superlucky84.github.io/lithent/#/guide/concurrent-rendering)
and [release notes](./CHANGELOG.md).

<br />

## License

[MIT](LICENSE) © [superlucky84](https://github.com/superlucky84)

<br />

<div align="center">
  <sub>Built with ❤️ by the Lithent community</sub>
</div>
