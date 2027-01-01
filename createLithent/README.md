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
   - **Legacy Bridge (Shared WebMCP + Drop-in Widget)**: Plain non-Lithent host page + `<legacy-cart-widget>` sharing one `state-ref` store, `getSharedAgentBridge(document)`, and `agentDraft` inline diff review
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

### SSR Template (Express)

- Server-side rendering with Express
- File-based routing in `/src/pages/`
- MDX support via `@lithent/lithent-mdx`
- Hot Module Replacement (HMR)
- Tailwind CSS pre-configured
- State management with [state-ref](https://github.com/superlucky84/state-ref)

#### Routing Rules

Routing is determined by filenames under `/src/pages/`:

- `src/pages/index.tsx` → `http://localhost:3000/`
- `src/pages/one.tsx` → `http://localhost:3000/one`
- `src/pages/index._type.tsx` → `http://localhost:3000/:type`
- `src/pages/one._type._name.tsx` → `http://localhost:3000/one/:type/:name`

Dynamic segments use underscore (`_`) prefix.

#### MDX Support

Drop `.mdx` files in `src/pages/` and they compile automatically:

```bash
src/pages/docs.mdx → http://localhost:3000/docs
```

Hot reload works seamlessly with MDX files.

### SPA Template (Vite)

- Pure client-side rendering
- Vite-powered development
- Fast HMR and build times
- Tailwind CSS pre-configured
- Static hosting (configure an SPA fallback so History API routes serve `index.html`)

### Widget Template (Custom Element)

- A lithent component registered as a standard Custom Element with `lithent/element`
- Shadow DOM styles: the host page's CSS does not break the widget, and the widget's CSS stays inside
- Builds one self-contained `<script>` file (about 6 KB brotli for the demo, lithent included) and an ES module
- A dev host page that uses the widget only through attributes, properties and DOM events
- A size budget that fails the build when the bundle grows past it
- Hot reload for components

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
