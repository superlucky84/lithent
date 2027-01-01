---
title: 3-Layer Scoped CSS & Design System (Pillar D)
category: reference
version: '{{VERSION}}'
---

# 3-Layer AI-First Styling (`*.scoped.css`)

Lithent 2.0 uses a 3-Layer CSS architecture with **0B JS style runtime** in Light DOM production builds:

1. **Layer 1 — Design Tokens (`src/tokens.css`, `src/reset.css`)**:
   Semantic CSS custom properties inside `@layer tokens { :root, :host { --color-*, --space-*, --radius-*, --text-*, --shadow-* } }`. Inherit naturally across Light DOM, Shadow DOM, and `lithent/live`.
2. **Layer 2 — Copy-Owned Typed Primitives (`src/ui/`)**:
   `<Stack gap align justify>`, `<Row gap align justify wrap>`, `<Grid gap cols min align>` backed by `Layout.scoped.css` (`data-gap`, `data-cols`, `data-align`). Owned in your repository with strict TypeScript union props.
3. **Layer 3 — Component-Scoped CSS (`*.scoped.css`)**:
   Standard CSS files imported as side effects (`import './Card.scoped.css'`).

## How Scoping Works (`DC-8`–`DC-11`)

`@lithent/lithent-vite` compiles `*.scoped.css` with Lightning CSS:

- Selectors are rewritten with zero-specificity `:where([data-l-<hash>])` keyed by the `.scoped.css` file path (multiple components importing the same `.scoped.css` share one hash).
- Intrinsic HTML elements (`<div>`, `<button>`, `fTags.*`, `h('div', ...)`) inside the importing TSX/TS file receive `data-l-<hash>=""` at build time.
- **Intrinsic element rule**: Scoped classes only match intrinsic elements in the importing file, not custom components (`<Stack>`, `<Link>`). Place scoped classes on an intrinsic wrapper element (`<article class="card"><Stack>...</Stack></article>`).
- **`:global(...)` escape hatch**: Use inside a scoped selector for `innerHTML` or third-party widgets (e.g. `.prose :global(h2) { margin-top: var(--space-5); }`). Bare top-level `:global(.x)` is flagged as a global leak.
- **SSR & Route CSS Splitting**: Works automatically with `@lithent/router` SSR manifests and `screenSize({ max })` budgets.

## Shadow DOM Custom Elements (`lithent/element/scoped`)

Enable Shadow DOM adoption in `vite.config.js`:

```js
import lithentVitePlugin from '@lithent/lithent-vite';

export default {
  plugins: [
    lithentVitePlugin({ scopedCss: { shadow: 'only' } }), // or { shadow: true } for mixed Light + Shadow
  ],
};
```

- `lithent/element/scoped` lazily adopts `CSSStyleSheet` into each `ShadowRoot.adoptedStyleSheets` (strict CSP safe — no `<style>` tags or `'unsafe-inline'`).
- In Light DOM apps (`scopedCss` default), `lithent/element/scoped` is never imported (0B).
- Supply Layer 1 tokens into Shadow DOM with `defineElement('my-el', Comp, { styles: [tokensCss] })`.

## `lithent/live` Portability

Pass `{ code, styles }` to `mountLive` (or `<lithent-live>`): styles are scoped identically inside the sandbox and promote directly to `<route>.scoped.css` during Pillar B Source Promotion without rewriting CSS.

## Design System Manifest & Reverse Lookup

Inspect tokens and Layer 2 `ui/` component prop variants in one compact JSON payload before editing UI:

- **CLI**: `npx lithent-router routes --json` (includes `designSystem: { tokens, components }` when `tokens.css` or `ui/` exists)
- **Reverse lookup**: `npx lithent-router routes src/ui/Layout.tsx` lists every route affected by a Layer 2 primitive change
- **Dev MCP**: `lithent_get_design_system` tool (optionally pass `{ scopeAttr: 'data-l-<hash>' }` to map a DOM scope attribute back to its `.scoped.css` and component files)

## `ax-dx` Static CSS Guardrails (`DC-13`)

Active automatically in `@lithent/lithent-vite`:

- **Global leak**: Warns on plain `.css` files outside `tokens.css`/`reset.css`/`normalize.css`/`fonts.css`/`global.css`/`globals.css` (skips `*.module.css` and `?inline`) and on unanchored bare `:global(...)`.
- **Token bypass**: When `src/tokens.css` exists, warns on hardcoded hex/`rgb()`/`hsl()`/`oklch()` colors inside `*.scoped.css` (default `'warn'`; opt in to `'error'` via `scopedCss: { guardrails: { tokenBypass: 'error' } }`). Skips `tokens.css` itself, `var(--...)` relative colors, strings, and `url(...)`.
- **Static class mismatch**: Flags unknown or unused static classes in `*.scoped.css` (automatically skips files using dynamic class expressions, spreads, destructured `fTags`, or root `global.css`).
- **Local escape hatch**: Add `/* lithent-css-ignore */` on the line (or standalone comment on the line above) or `/* lithent-css-ignore-file */` at the top of the file.

## Dev-Only `layoutAudit` Reverse Mapping

In dev mode (`apply: 'serve'`, 0B in production), `@lithent/lithent-vite` exposes `window.__LITHENT_SCOPED_CSS_MAP__` and `/@lithent-scoped-css/map`. Use `resolveScopedCssSource` and `enrichLayoutAudit` from `@lithent/router/axtape` to attribute `@axtape/core` layout overflow issues directly to the offending `.scoped.css` file.
