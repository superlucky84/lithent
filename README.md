<img src="./lithentDocs/public/lithent.png" alt="Lithent" height="60" align="left" style="margin-right: 10px;" />

# Lithent &nbsp; [![CI](https://github.com/superlucky84/lithent/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/superlucky84/lithent/actions/workflows/ci.yml) [![npm version](https://img.shields.io/npm/v/lithent.svg)](https://www.npmjs.com/package/lithent) [![Bundle Size](https://img.shields.io/bundlephobia/minzip/lithent)](https://bundlephobia.com/package/lithent) [![License](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE) [![TypeScript](https://img.shields.io/badge/TypeScript-Ready-blue.svg)](https://www.typescriptlang.org/)

<br clear="left"/>

**Lithent is a JavaScript library for building lightweight, predictable UIs with familiar closure-based patterns.**

It trims away unnecessary magic and complex APIs so your UI code stays simple, explicit, and easy to reason about.

<br />

<div align="left">

### 🚀 [Get Started](https://superlucky84.github.io/lithent/#/guide/quick-start) · 📖 [Documentation](https://superlucky84.github.io/lithent/#/) · 💡 [Examples](https://superlucky84.github.io/lithent/#/examples/1) · ▶️ [Try it online](https://stackblitz.com/github/superlucky84/lithent/tree/main/createLithent/basic)

</div>

<br />

## Why Lithent?

**Lightweight DOM manipulation without the framework weight.** The ~4.9KB Brotli core (minified UMD) drives complete UIs. Need state management? Opt into helpers like expansion packs instead of adopting a full stack.

Bring in only what you need — let the stack scale with your project.

**Design philosophy:**

- **Small Bundle** — ~4.9KB Brotli core (minified UMD) with optional extensions
- **Closure-based State** — No magic, just JavaScript
- **Manual or Reactive** — Choose your update strategy
- **Progressive Enhancement** — From static HTML to full SPA

### How it compares

|                                        | Lithent                                   | Preact                           | React                                |
| -------------------------------------- | ----------------------------------------- | -------------------------------- | ------------------------------------ |
| Core size (Brotli)                     | ~4.9KB                                    | ~4.5KB                           | ~94KB (`react` + `react-dom/client`) |
| Component state                        | Closure variables                         | Hooks (or Signals)               | Hooks                                |
| Rules of hooks                         | None                                      | When using hooks                 | Yes                                  |
| Updates                                | Manual `renew()` or reactive helpers      | Automatic                        | Automatic                            |
| No-build templates                     | Included (`lithent/ftags`, `lithent/tag`) | Separate `htm` package           | Not built in                         |
| Export a component as a Custom Element | Included (`lithent/element`, <1KB)        | Separate `preact-custom-element` | Not built in                         |

<sub>Sizes are the minified production builds compressed with Node's default Brotli settings (lithent 1.25.9 UMD, Preact 11.2.0, React 19.3.1), measured on 2026-11-13. Lithent is in the same weight class as Preact; it differs in the component model, not in size.</sub>

### Benchmark

In the official [js-framework-benchmark](https://krausest.github.io/js-framework-benchmark/2026/chrome158.html) results (Chrome 158, keyed implementations), Lithent sits with Lit, Vue and Preact and well ahead of React:

| Implementation          | CPU score (lower is faster) | First paint (ms) | Transfer size (kB, compressed) |
| ----------------------- | --------------------------: | ---------------: | -----------------------------: |
| **Lithent 1.25.9**      |                    **1.28** |         **52.4** |                        **5.9** |
| Lit 3.2.0               |                        1.27 |             58.6 |                            7.3 |
| Vue 3.5.39              |                        1.29 |             94.8 |                           23.3 |
| Preact 11.0.0 (classes) |                        1.31 |             53.1 |                            6.2 |
| React 19.2.0 (hooks)    |                        1.55 |            228.9 |                           51.4 |

<sub>The CPU score is the weighted geometric mean the results page shows: how much slower than the fastest implementation, averaged over the nine CPU benchmarks. Lithent ranks 96th of 214 keyed implementations. First paint and size are medians of the published samples for each benchmark app. The Lithent entry carries note [#1261](https://github.com/krausest/js-framework-benchmark/issues/1261) (manual caching of (v)dom nodes) because its rows use `cacheUpdate`. Checked on 2026-11-23.</sub>

<br />

## Quick start

### Create a new project

```bash
npx create-lithent@latest
```

Pick a project name and template (SSR / SPA / Widget) and you’re ready to go.

### Install via npm

```bash
npm install lithent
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

## Two ways to build components

Lithent offers two complementary styles you can freely mix in the same project.

**Manual Mode** — Explicit control with `renew()`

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

**Light API Mode** — Automatic reactivity

```tsx
import { lmount } from 'lithent';
import { lstate } from 'lithent/helper';

const Counter = lmount(() => {
  const count = lstate(0);
  return () => <button onClick={() => count.value++}>{count.value}</button>;
});
```

> **[📚 Explore component patterns in detail](https://superlucky84.github.io/lithent/#/guide/mounter)**

Component updates use `renew()` from `mount`, or `useRenew()` inside `lmount`.
Upgrading from before 1.25.2? See the [props guide](https://superlucky84.github.io/lithent/#/guide/props).

<br />

## Key features

### Core

- **mount / lmount** — Component initialization
- **Portal** — Render outside parent DOM
- **Hooks** — Lifecycle callbacks (`mountCallback`, `updateCallback`, `mountReadyCallback`)
- **Ref** — Direct DOM access

### Helpers (optional)

- **state / lstate** — Reactive state management
- **computed** — Derived values
- **effect** — Side effects
- **store / lstore** — Global state
- **context / lcontext** — Cross-component data sharing
- **ErrorBoundary** — Render error recovery with automatic `resetKeys`

### Custom Elements (optional)

- **lithent/element** — Register a component as a standard Custom Element and embed it in any page (plain HTML, server templates, React, Vue) with a script and a tag. Shadow DOM style isolation, attribute/property props, DOM events. Under 1KB on top of the core.

```js
import { defineElement, emit } from 'lithent/element';

defineElement('pay-button', PayButton, { props: { amount: Number } });
// <pay-button amount="1000"></pay-button>
```

> **[🧩 Custom Elements guide](https://superlucky84.github.io/lithent/#/guide/element)**

### AI agents and generative UI (optional)

- **lithent/agent** — Declare a component's actions and state once; people use them from the UI and AI agents call the same closures through a bridge with JSON Schema tools (in-app copilots, tests, browser WebMCP). About 2.3KB.
- **lithent/live** — Run widget code an LLM wrote, with no build step, in a sandboxed iframe, and keep driving it through the same bridge after people use it. `<lithent-live>` puts it on any page.

```js
import { agentAction, agentState } from 'lithent/agent';
import { mountLive } from 'lithent/live';
import { sandboxRuntimeCode } from 'lithent/live/runtime';

const widget = await mountLive({
  code,
  container,
  runtimeCode: sandboxRuntimeCode,
});
await widget.bridge.callTool('set_filter', { status: 'done' });
```

> **[🤖 Agent-Native Components guide](https://superlucky84.github.io/lithent/#/guide/agent-native)** · **[✨ Generative UI guide](https://superlucky84.github.io/lithent/#/guide/live)**

### Routing (optional)

- **@lithent/router** — Nested routes, data loaders, actions and forms, `useFetcher`, route middleware, head management (`<Meta />`, `<Links />`), `<Scripts />` with CSP `nonce`, route typegen (`+types`), SSR, and static prerendering (SSG), modeled on React Router 8. Works on both cores.

> **[🧭 Router guide](https://superlucky84.github.io/lithent/#/guide/router)**

### Template options

- **JSX** — Via Vite plugin
- **FTags** — Function-style tags (no build step)
- **HTM** — Tagged template literals
- **Template Strings** — Custom templates

> **[📖 View full API reference](https://superlucky84.github.io/lithent/#/)**

Event props such as `onClick` register native listeners; see the
[DOM event contract](skills/lithent/reference/events.md) for listener options.

<br />

## Ecosystem

| Package                                                                             | Description                                                                                                                                       |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| [lithent](https://www.npmjs.com/package/lithent)                                    | Core library (~4.9KB Brotli, minified UMD)                                                                                                        |
| [lithent/helper](https://www.npmjs.com/package/lithent)                             | Reactive state helpers and `ErrorBoundary`                                                                                                        |
| [lithent/ssr](./ssr/README.md)                                                      | Server‑side rendering                                                                                                                             |
| [lithent/ftags](https://www.npmjs.com/package/lithent)                              | Function‑style tag API                                                                                                                            |
| [lithent/tag](https://www.npmjs.com/package/lithent)                                | HTM template support                                                                                                                              |
| [lithent/element](./element/README.md)                                              | Register components as Custom Elements, embeddable in any page ([guide](https://superlucky84.github.io/lithent/#/guide/element))                  |
| [lithent/test](./test/README.md)                                                    | Render, wait for and clean up components in tests ([guide](https://superlucky84.github.io/lithent/#/guide/testing))                               |
| [lithent/agent](./agent/README.md)                                                  | People and AI agents share component actions and state ([guide](https://superlucky84.github.io/lithent/#/guide/agent-native))                     |
| [lithent/live](./live/README.md)                                                    | Run LLM-generated widgets in a sandbox, driven by agents ([guide](https://superlucky84.github.io/lithent/#/guide/live))                           |
| [lithent-concurrent](./lithentConcurrent/README.md)                                 | Separate core with priority scheduling and interruptible low-priority builds                                                                      |
| [lithent-concurrent/helper](./lithentConcurrent/README.md#lithent-concurrenthelper) | Deferred state and component-local pending queries                                                                                                |
| [@lithent/router](./packages/router/README.md)                                      | Nested routes, loaders, actions/forms, fetchers, middleware, `+types`, SSR & SSG ([guide](https://superlucky84.github.io/lithent/#/guide/router)) |
| [@lithent/lithent-vite](./packages/lithentVite/README.md)                           | Vite plugin with JSX/TSX and MDX component HMR                                                                                                    |
| [@lithent/lithent-mdx](./packages/lithentMdx/README.md)                             | MDX plugin for Vite                                                                                                                               |
| [@lithent/lithent-template-vite](./packages/lithentTemplateVite/README.md)          | `.ltsx` template syntax Vite plugin                                                                                                               |
| [create-lithent](https://www.npmjs.com/package/create-lithent)                      | Project scaffolding tool (SPA, SSR, and Custom Element widget templates)                                                                          |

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
