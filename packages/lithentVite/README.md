# @lithent/lithent-vite

Official Vite plugin for Lithent with HMR support.

## Overview

`@lithent/lithent-vite` is a Vite plugin that enables Hot Module Replacement (HMR) for Lithent components during development. It automatically injects HMR boundaries around your components, allowing you to see changes instantly while keeping unaffected parent components mounted. Changed `mount`/`lmount` components remount and reset their closure state.

## Features

- **Hot Module Replacement**: Instant updates during development
- **Automatic HMR boundaries**: Supports `mount`, `lmount`, and stateless JSX components
- **Marker support**: Explicit HMR boundary control with comments
- **Type-safe**: Full TypeScript support
- **Zero config**: Works out of the box with sensible defaults

## Installation

```bash
npm install @lithent/lithent-vite
# or
pnpm add @lithent/lithent-vite
# or
yarn add @lithent/lithent-vite
```

**Peer Dependencies:**

- `lithent: ^1.25.0`
- `vite: ^8.0.0`

## Usage

### Basic Setup

Add the plugin to your `vite.config.js` or `vite.config.ts`:

```typescript
import { defineConfig } from 'vite';
import lithentVitePlugin from '@lithent/lithent-vite';

export default defineConfig({
  plugins: [lithentVitePlugin()],
});
```

### With Options

```typescript
import { defineConfig } from 'vite';
import lithentVitePlugin from '@lithent/lithent-vite';

export default defineConfig({
  plugins: [
    lithentVitePlugin({
      // Include specific file patterns (default: [/\\.([cm]?[tj]sx?)$/])
      include: /\\.tsx?$/,

      // Custom HMR boundary marker (default: '/* lithent:hmr-boundary */')
      boundaryMarker: '/* lithent:hmr-boundary */',

      // Custom import specifiers
      createBoundaryImport: 'lithent/devHelper',
      tagFunctionImport: 'lithent',

      // Enable devtools in production (default: false)
      devtoolsInProd: false,

      // JSX import source (default: 'lithent')
      jsxImportSource: 'lithent',

      // Use lithent-template-vite ahead of HMR transforms
      template: {
        extensions: ['.ltsx'],
      },

      // Auto-scoped *.scoped.css (default: true, Light DOM 0B runtime)
      // Use { shadow: true | 'only' } for Shadow DOM (lithent/element/scoped)
      scopedCss: true,
    }),
  ],
});
```

### SSR Setup (Express/Node.js)

For server-side rendering with Vite middleware:

```javascript
import express from 'express';
import { createServer as createViteServer } from 'vite';
import lithentVitePlugin from '@lithent/lithent-vite';

const app = express();

const vite = await createViteServer({
  plugins: [lithentVitePlugin()],
  server: { middlewareMode: 'ssr', hmr: true },
});

app.use(vite.middlewares);
```

## How It Works

### Automatic HMR Boundaries

The plugin gives each top-level component its own development boundary. It
supports `mount`, `lmount`, and stateless functions that return JSX (including
arrow functions, function declarations, and default exports):

```tsx
export const Badge = ({ label }: { label: string }) => <span>{label}</span>;

export function Card({ title }: { title: string }, children: JSX.Element[]) {
  return (
    <article>
      <Badge label="Info" />
      {title}
      {children}
    </article>
  );
}
```

Lithent still passes children as the second argument. No `mount` wrapper or
marker is required for stateless JSX components. Development proxies keep
existing imports pointed at the latest implementation, including after parent
redraws or an unmount/remount. Several components can share a file without
being replaced with each other's implementations.

Stateless components can also return a JSX list, a locally computed JSX value,
their children, or an empty value (`null`, `undefined`, `false`, `[]`). Namespace
imports and named default functions are supported. Function declarations keep
their hoisting behavior. Async functions and generators are not component
boundaries.

Calling a stateless function directly (for example, `{Badge(props)}`) updates
its caller's existing render closure instead of replacing that caller with the
stateless function. The caller keeps its state.

HMR remounts the changed module's components; unaffected parents keep their
state. Files without component boundaries propagate updates to their importers.
An entry that only renders (or only defines Custom Elements) has no importer but
the page, so editing it reloads the page.
Removing a component can also invalidate its importers. Production builds do
not inject HMR code by default; application function signatures stay unchanged.

When a file also exports ordinary values, unchanged exports allow component
updates to stay within that file. Changed values or export names propagate to
importers so they see the new values; affected importer components can remount.
Re-exported values also propagate updates. HMR runs cleanup for the previous
mount before registering its replacement.

### Explicit HMR Boundaries

Use marker comments for fine-grained control:

```tsx
import { mount } from 'lithent';

/* lithent:hmr-boundary default */

const App = mount((renew, props) => {
  return () => <div>Hello World</div>;
});

export default App;
```

## API

### `lithentVitePlugin(options?)`

Create a Vite plugin instance.

**Options:**

```typescript
interface LithentVitePluginOptions {
  /**
   * File patterns to include for transformation
   * Can be a single RegExp or an array of RegExp.
   * By default only the app's own files are transformed: files under the
   * project root and outside `node_modules`. Library code (dependencies, or a
   * workspace-linked package's build) is never an HMR boundary. Passing
   * `include` also lets files outside the root in, for example the source of
   * a sibling package in a monorepo. `node_modules` is never transformed.
   * @default [/\.([cm]?[tj]sx?|mdx)$/] (inside the project root)
   */
  include?: RegExp | RegExp[];

  /**
   * Custom HMR boundary marker string
   * @default '/* lithent:hmr-boundary */'
   */
  boundaryMarker?: string;

  /**
   * Import specifier for createHmrBoundary
   * @default 'lithent/devHelper'
   */
  createBoundaryImport?: string;

  /**
   * Import specifier for tag functions (mount, etc)
   * @default 'lithent'
   */
  tagFunctionImport?: string;

  /**
   * Enable HMR devtools in production builds
   * @default false
   */
  devtoolsInProd?: boolean;

  /**
   * JSX import source for automatic JSX transform
   * @default 'lithent'
   */
  jsxImportSource?: string;

  /**
   * Enable lithent-template-vite preprocessing before HMR transforms.
   * Pass `true` to use defaults or provide the underlying template plugin options.
   */
  template?: boolean | LithentTemplateViteOptions;

  /**
   * Enable the dev-only MCP bridge exposing `lithent/agent` (and `#182`
   * `@lithent/router/axtape` causal traces) to local AI coding agents.
   * Strictly `apply: 'serve'` (0 B in production builds).
   */
  agentMcp?: boolean | LithentAgentMcpOptions;
}
```

### Dev-Server MCP Bridge (`agentMcp` / `lithentAgentMcpPlugin`)

Expose the running browser's `lithent/agent` `AgentBridge` (`listTools`, `getState`, `callTool`, `subscribe`) — and `@lithent/router/axtape` causal turn traces when connected — directly to local AI coding agents (Claude Code, Codex CLI, Cursor, Antigravity) over MCP during development.

- **Strictly dev-only (`apply: 'serve'`)**: emits **0 B** in production `vite build`.
- **Loopback-only by default**: rejects non-loopback `remoteAddress`, untrusted `Origin`, and DNS-rebinding `Host` headers with HTTP `403`.
- **Approval & read-only safe**: preserves `lithent/agent` `confirm` policies and supports server-enforced `readOnly: true`. A `requiresConfirm` tool has no server timeout once the page starts it: the call ends when the user rejects it, the approved tool finishes, or the tab reloads or closes. `callTimeoutMs` and `timeoutMs` do not limit how long an approved tool runs.
- **Works in both standalone Vite and Express `middlewareMode: true`**: piggybacks on Vite's `server.ws` + `server.middlewares` + `transformIndexHtml`, so SSR templates (`createLithent/agent-app`, `createLithent/express`) work with zero changes to `server.js`.

```typescript
// vite.config.ts
import { defineConfig } from 'vite';
import lithentVitePlugin from '@lithent/lithent-vite';

export default defineConfig({
  plugins: [
    lithentVitePlugin({
      agentMcp: true,
      // Or with options:
      // agentMcp: {
      //   path: '/__lithent_mcp',
      //   readOnly: false,
      //   callTimeoutMs: 15000,
      //   bridgeGlobal: '__lithentAgentBridge',
      //   allowNonLocalhost: false,
      //   maxBodyBytes: 1_048_576,
      // },
    }),
  ],
});
```

You can also register the standalone companion plugin directly via `lithentAgentMcpPlugin(options?)`.

**MCP Tools Exposed (`/__lithent_mcp`):**

- `lithent_list_clients` — list connected dev browser tabs (`clientId`, `url`, `hasBridge`, `hasAxtape`, `toolCount`)
- `lithent_list_tools` — list `AgentBridge.listTools()` (preserving `inputSchema` and `requiresConfirm`)
- `lithent_get_state` — read `AgentBridge.getState()` + recent `tools-changed` / `state-changed` subscription events
- `lithent_call_tool` — invoke a semantic tool (respects `readOnly` & `confirm`; returns `#182` `LithentTurnTrace` when `@lithent/router/axtape` is active, or `agentStateDiff` fallback otherwise)
- `lithent_get_trace` — read latest `@lithent/router/axtape` causal trace & router/renew snapshot
- `lithent_get_routes` — find the source files behind an address (such as the `url` of a tab), or every screen that uses a file. The same answer as `npx lithent-router routes --json`, read from the files on disk, so no tab has to be open. Listed when the app has `@lithent/router` 0.10 or later

**Timeouts:** `callTimeoutMs` and the `timeoutMs` argument of `lithent_call_tool` limit tools without `requiresConfirm`. A timeout does not stop a tool that has started. An error says whether the tool did not start or may have run; in the second case the agent should read `lithent_get_state` before it calls the tool again. Your MCP client may have its own tool timeout; raise it if approvals take longer, because the action still runs if you approve it after the client gave up.

**Connecting Local AI Coding Agents:**

- **Streamable HTTP**: point your MCP client to `http://127.0.0.1:5173/__lithent_mcp` (or port `3000` for Express SSR templates).
- **Stdio CLI bridge**:

```json
{
  "mcpServers": {
    "lithent-agent": {
      "command": "npx",
      "args": ["lithent-agent-mcp", "--url", "http://127.0.0.1:5173/__lithent_mcp"]
    }
  }
}
```

### `DEFAULT_BOUNDARY_MARKER`

The default marker string:

```typescript
export const DEFAULT_BOUNDARY_MARKER = '/* lithent:hmr-boundary */';
```

## State Preservation

During HMR updates:

- **Props are preserved**: Component props are maintained
- **Closure state is reset**: Variables inside mount closures are re-initialized
- **External state persists**: State from `lithent/helper` (state, store) persists

This is intentional behavior to ensure clean state during development.

## Troubleshooting

### HMR not working

1. Ensure the plugin is loaded before other transform plugins
2. Check that files match the `include` pattern. Files outside the project
   root (a component package linked from elsewhere in a monorepo) need an
   explicit `include`, such as `include: [/\/packages\/ui\/src\/.*\.tsx$/]`
3. Verify `import.meta.hot` is available (dev mode only)

### TypeScript errors

Add Vite client types to your `tsconfig.json`:

```json
{
  "compilerOptions": {
    "types": ["vite/client"]
  }
}
```

## Related Packages

- `@lithent/hmr-parser` - Core HMR transformation logic
- `lithent` - Core Lithent library
- `lithent/devHelper` - Browser-side HMR runtime

## License

MIT

## Repository

https://github.com/superlucky84/lithent
