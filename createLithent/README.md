# create-lithent

The official scaffolding tool for [Lithent](https://superlucky84.github.io/lithent/#/) projects.

## Quick Start

### Prerequisites

- **Node.js 20.19 or 22.12+** for the Vite 8 templates
- Basic command line experience

### Creating a New Project

Run the following command in your terminal:

```bash
npx create-lithent@latest
```

This command installs and runs `create-lithent`, which will guide you through the project setup process.

### Setup Process

The CLI will prompt you for:

1. **Project name**: Choose a name for your project directory
2. **Template type**: Select one of five options:
   - **SSR (Express + 2.0 Pipeline + 3-Layer CSS)**: Server-side rendering with Express, `@lithent/router`, `@lithent/fp`, and 3-Layer CSS (`tokens.css` → `ui/` → `*.scoped.css`)
   - **SPA (Vite + 2.0 Pipeline + 3-Layer CSS)**: Client-side rendering with Vite, `@lithent/router`, `@lithent/fp`, and 3-Layer CSS
   - **Widget (Custom Element + Shadow Scoped CSS)**: A single-file `<script>` widget using `@lithent/fp` and automatic Shadow DOM `adoptedStyleSheets` (`lithent/element/scoped`)
   - **Legacy Bridge (Shared WebMCP + Drop-in Widget)**: Plain non-Lithent host page + `<legacy-cart-widget>` sharing one `state-ref` store, `getSharedAgentBridge({ document })`, and `agentDraft` inline diff review
   - **Agent App (SSR + Router + WebMCP + Copilot)**: Full-stack `@lithent/router` SSR workspace wired with `@lithent/router/agent`, `lithent/agent`, WebMCP, confirmation modal, and a vendor-agnostic `Cmd+K` BYOK Copilot panel

The SSR and SPA templates start with the same recipe catalog written on the Lithent 2.0 Pipeline (`@lithent/fp` + `fp-pack`) and 3-Layer CSS (`src/tokens.css`, `src/ui/` `<Stack>`/`<Row>`/`<Grid>`, `*.scoped.css`) alongside a 1.x `mount` interop counter. The widget template starts with a strict-CSP Shadow DOM feedback card, the legacy-bridge template connects a vanilla host page and a drop-in Lithent widget on one WebMCP bridge, and agent-app starts with an SSR task workspace.

To skip the prompts, name the template:

```bash
npx create-lithent@latest my-app --template ssr            # or spa, widget, legacy-bridge, agent-app
```

### Installation and Development

Once scaffolded, navigate to your project and start developing:

```bash
cd <your-project-name>
npm install
npm run dev
```

Your Lithent project will be running locally. The default template uses JSX for component markup.

### Building for Production

When ready to deploy:

```bash
npm run build
```

This creates an optimized production build in the `./dist` directory. The
widget template builds `dist/<project-name>.js`, the single file a page loads,
and prints its size.

For **SSR projects**, start the production server with:

```bash
npm run start
```

## Template Features

### SSR Template (Express + 2.0 Pipeline + 3-Layer CSS)

- Server-side rendering with Express + `@lithent/router` file-based routes in `src/routes/` (`src/routes/index.tsx`, `src/routes/recipe.$id.tsx`, etc.)
- Lithent 2.0 Pipeline (`@lithent/fp` + `fp-pack`) components alongside a 1.x `mount` interop counter
- 3-Layer AI-First CSS (`src/tokens.css` → copy-owned `src/ui/` primitives → `*.scoped.css` compiled by `@lithent/lithent-vite` with 0B JS style runtime in production)
- MDX support via `@lithent/lithent-mdx` and Hot Module Replacement (HMR)

### SPA Template (Vite + 2.0 Pipeline + 3-Layer CSS)

- Pure client-side rendering with Vite 8 and `@lithent/router`
- Lithent 2.0 Pipeline (`@lithent/fp` + `fp-pack`) + 3-Layer CSS (`src/tokens.css`, `src/ui/`, `*.scoped.css`)
- Fast HMR and build times
- Static hosting (configure an SPA fallback so History API routes serve `index.html`)

### Widget Template (Custom Element + Shadow Scoped CSS)

- A Lithent 2.0 Pipeline (`@lithent/fp`) component registered as a standard Custom Element with `lithent/element`
- Strict-CSP Shadow DOM styling via `lithent/element/scoped` (`adoptedStyleSheets`, zero `<style>` tag injection) + 3-Layer CSS tokens and primitives
- Builds one self-contained `<script>` file (~12 KB brotli for the 2.0 Pipeline + 3-Layer demo, lithent + `@lithent/fp` included; ~5.5 KB ES module)
- A dev host page that interacts with the widget only through attributes, properties, and DOM events
- A size budget (`scripts/size.mjs`) that fails the build when the bundle grows past it

### Legacy Bridge Template (Shared WebMCP + Drop-in Widget)

- Plain non-Lithent HTML/TypeScript host page + drop-in `<legacy-cart-widget>` Shadow DOM Custom Element
- Shared `state-ref` store (`src/store.ts`) observed by both vanilla host DOM and Lithent widget
- Document-scoped WebMCP bridge via `getSharedAgentBridge({ document })` from `lithent/agent/shared` unifying legacy actions (`legacy_add_item`) and widget tools (`cart__proposeCartUpdate`)
- Transactional AI drafts (`withStore(cartStore, { agentDraft: true })` + `defineAction({ writes })` + `draftReview`) with inline diff and 1-click `Apply` / `Partial Apply` / `Discard`

### Agent App Template (SSR + Router + WebMCP + Copilot)

- Full-stack Express + Vite SSR workspace powered by `@lithent/router` (`serverLoaders: true`)
- Connected to `lithent/agent` and WebMCP (`document.modelContext`) via `@lithent/router/agent`
- Deny-by-default `exposeLoaderData` / `exposeActionData` allow-lists keeping internal fields out of agent state
- Shared `ConfirmModal` approval gate (`confirm: true` by default on mutating `POST`/`PATCH`/`DELETE` actions)
- Vendor-neutral `Cmd+K` BYOK Copilot panel (OpenAI-compatible / Ollama, Anthropic Messages, plus zero-key Local Demo mode)

## Using Lithent from CDN

You can use Lithent without a build step by loading it from a CDN:

```html
<script src="https://cdn.jsdelivr.net/npm/lithent/dist/lithent.umd.js"></script>
<script src="https://cdn.jsdelivr.net/npm/lithent/ftags/dist/lithentFTags.umd.js"></script>
```

Use `ftags` or `htm` for templates when working without JSX.

**[📦 View all available CDN URLs](https://superlucky84.github.io/lithent/#/guide/quick-start)**

## Documentation

- **[Full Documentation](https://superlucky84.github.io/lithent/#/)** - Complete guide and API reference
- **[Quick Start Guide](https://superlucky84.github.io/lithent/#/guide/quick-start)** - Detailed setup instructions
- **[Examples](https://superlucky84.github.io/lithent/#/examples/1)** - Live examples and patterns

## License

MIT © [superlucky84](https://github.com/superlucky84)
