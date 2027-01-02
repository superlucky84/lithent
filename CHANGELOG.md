# Release notes

## 2027-01-02

### lithent 2.0.0

- **Lithent 2.0 release (#216, #226)** — core bundles (`src/`, `lithentConcurrent/src/`) remain untouched at 0B growth (`4,894 / 4,900 B` brotli) with full 1.x `mount`/`lmount` interoperability.
- **Document-scoped shared WebMCP bridge (`lithent/agent/shared`)**: `getSharedAgentBridge({ document })` unifies legacy host actions and `<lithent-element>` micro-widgets per `Document` without SSR singletons (`DC-5`, #230).
- **Agent-wired Custom Elements (`lithent/element`)**: `defineElement(tag, Comp, { agent: { webmcp, exposeBridge, scopeId } })` manages mount/unmount/document-adoption lifecycle and confirmation overlays automatically (#230).
- **Strict-CSP Shadow DOM scoped CSS helper (`lithent/element/scoped`)**: lazy `CSSStyleSheet` adoption into `adoptedStyleSheets` (`createScopeRef`, `mergeScopeRef`, `withScopeRef`), tree-shaken to 0B in Light DOM builds while keeping `lithent/element` at `1,000 / 1,000 B` brotli (#226, #231).
- **Opt-in 2.0 Pipeline sandbox runtime (`lithent/live/runtime/fp`)**: exposes `sandboxFpRuntimeCode` alongside `{ code, styles }` promotion compatibility (#228, #231).
- **Unified 2.0 skills & addon**: bundled `skills/lithent/` (`SKILL.md`, `reference/fp.md`, `reference/styling.md`) and `lithent-agent-addon.md` updated for the Core-6 Golden Path, `@lithent/fp`, transactional drafts, and 3-Layer CSS (#231).

### @lithent/router 0.12.0

- **New `./fp` entry point (`@lithent/router/fp`)**: `guardRedirect`, `guardStatus`, `parseSearchStep`, and opt-in `requestPipeline` for `createStaticHandler(routes, { pipeline })` using `fp-pack` `pipeAsyncSideEffect` + `pipeWithDeps` (#229).
- **Design System Manifest & Layer 2 reverse lookup**: `lithent-router routes --json` / `describeRoutes()` expose `tokens.css` variables and `ui/` component prop metadata (`<Stack>`, `<Row>`, `<Grid>`), and map Layer 2 edits back to affected routes (#226, #231).
- **Dev-only `layoutAudit` reverse mapping (`@lithent/router/axtape`)**: `resolveScopedCssSource` and `enrichLayoutAudit` map `data-l-<hash>` DOM nodes back to `.scoped.css` source files (dead-code-eliminated to 0B in production) (#226, #231).
- **Per-route `*.scoped.css` chunking** integrated with `screenSize()` and SSR parity (#231).
- `peerDependencies.lithent` widened to `^1.30.0 || ^2.0.0`.

### @lithent/lithent-vite 0.8.0

- **Auto-scoped `*.scoped.css` (Pillar D, #226)**: side-effect `import './Card.scoped.css'` compiles with Lightning CSS to `:where([data-l-<hash>])`, tags intrinsic HTML JSX/`fTags`/`h` elements, supports `:global(...)` escape hatches, ships 0B JS style runtime in Light DOM production builds, and supports `scopedCss: { shadow: true | 'only' }` for strict-CSP Shadow DOM adoption (#231).
- **Design System Manifest & Dev MCP**: adds `lithent_get_design_system` (with `scopeAttr` reverse lookup) and dev-only `/@lithent-scoped-css/map` (`apply: 'serve'`, 0B in prod) (#231).
- **`ax-dx` static CSS guardrails**: detects global CSS leaks, bare `:global(...)`, hardcoded color token bypasses (default `'warn'` when `src/tokens.css` exists, opt-in `'error'` via `guardrails: { tokens: 'error' }`), and static class mismatches with `/* lithent-css-ignore */` escape hatches (#231).
- `peerDependencies.lithent` widened to `^1.25.0 || ^2.0.0`.

### create-lithent 0.7.0

- **New `legacy-bridge` template (`--template legacy-bridge`)**: plain non-Lithent host page + `<legacy-cart-widget>` Shadow DOM Custom Element sharing one `state-ref` store, `getSharedAgentBridge({ document })`, and `agentDraft`/`draftReview` (#231).
- **2.0 Pipeline + 3-Layer CSS templates**: `express` (SSR), `basic` (SPA), and `widget` upgraded to `@lithent/fp` + 3-Layer CSS (`tokens.css`, copy-owned `ui/` `<Stack>`/`<Row>`/`<Grid>`, `*.scoped.css`); Tailwind removed (#231).

### lithent-concurrent 0.3.4

- `peerDependencies.lithent` widened to `^1.25.0 || ^2.0.0` (0B runtime change).

### @lithent/lithent-mdx 0.3.1

- `peerDependencies.lithent` widened to `^1.21.3 || ^2.0.0` (0B runtime change).

### @lithent/fp 0.1.0 (bootstrap registration)

- Registered in `.github/release-policy.json` (`baseline: "0.1.0"`) and `scripts/verify-release.mjs` (`@lithent/fp` and `@lithent/fp/behaviors` ESM/CJS/Node16/NodeNext consumer checks) with `peerDependencies.lithent: "^1.30.0 || ^2.0.0"`. First npm publish follows the new-package placeholder + Trusted Publisher steps in [RELEASING.md](./RELEASING.md).

## 2026-12-25

### @lithent/router 0.11.0

- **`screenSize()` stops a build when a screen is too large.** Add
  `screenSize({ max: '45 kB' })` from `@lithent/router/vite` to `plugins`. Every
  `vite build` adds up the JavaScript and CSS that the browser loads to open
  each screen, compressed with Brotli. Over the limit no file is written, and
  the build lists the largest parts with the imports that bring them in (#188).
  - It works with `routes.ts` and with route objects that the app gives to
    `createBrowserRouter()` itself.
  - `screens: { '/editor/:id': '120 kB' }` gives one screen its own limit.
    Without `max` the build prints the size of every screen.
- `lithent-router routes` shows the start of a routes array that it cannot read.
  Of an array on several lines it showed only `[`.
- Files that reach the browser are the same as in 0.10.0.

### lithent 1.31.2

- The bundled skill explains `screenSize()`.

### create-lithent templates (no package release)

- `basic`, `express` and `agent-app` now target `@lithent/router` `^0.11.0`.

### @lithent/router 0.10.0

- **`lithent-router routes` finds the files of a screen.** Give it an address
  and it prints the files from the layout to the page, with what the route takes
  from each one, the agent tools of it and its components, its `+types` file and
  the tests that import it. Give it a file and it prints every screen that uses the file, to know what
  to check after a change. Without either it prints every route. `--json` for
  tools (#188).
  - It works with `routes.ts` and with route objects that the app gives to
    `createBrowserRouter()` itself. The code of the app does not run. An array
    of routes that is not written out in the code, or that code changes
    anywhere, stops the command with its file and line.
  - `describeRoutes()` of `@lithent/router/vite` returns the same answer.
- `typegen` says that `routes.ts` has to export an array, when it does not.
- Files that reach the browser are the same as in 0.9.0.

### @lithent/lithent-vite 0.7.0

- **New MCP tool `lithent_get_routes`.** With `agentMcp` on, an AI agent asks
  for the files behind the `url` of a tab, or for the screens that use a file.
  It is the answer of `lithent-router routes --json`, and is listed when the app
  has `@lithent/router` 0.10 or later (#188).

### lithent 1.31.1

- The bundled skill explains `lithent-router routes`.

### create-lithent templates (no package release)

- `basic`, `express` and `agent-app` now target `@lithent/router` `^0.10.0`,
  and all four templates `@lithent/lithent-vite` `^0.7.0`.

### @lithent/router 0.9.0

- **Errors on the server are logged.** An error that the app did not throw on
  purpose is written to the server console once, with the route and the request.
  Until now a failed loader left no trace there. Pass `onError` to
  `createStaticHandler` to send it elsewhere instead, for example to an error
  tracker (#188).
- **In production the page no longer shows their messages.** The data for the
  browser had "Unexpected Server Error" before; the HTML had the message of the
  error itself, and now has the same text. `throw data('…', { status })` and a
  thrown `Response` are answers: their text still reaches the `ErrorBoundary`.
  - **Upgrading:** an error page that showed `error.message` of a thrown `Error`
    in production shows "Unexpected Server Error". Throw `data()` for what the
    visitor should read, and draw `error.data`.
  - Production is every server whose `NODE_ENV` is not `development` or `test`,
    also one that does not set it. The dev server of Vite sets it.
- **In development the console says what failed.** For navigations, submissions,
  fetchers and components: the loader, action, middleware, module or
  `validateSearch`, its route file and the URL. A 405 names the routes that
  matched and what to do.
- `useFetcher()` without a key and `useBlocker()` warn in development when they
  are called in the function that draws. Their result never reached the page.
- When something else than the router answers a data request, such as a proxy
  with a 502 page, the console shows the answer in development, and `error.data`
  is an `Error` like in a 404. It was the text of that page, which an error view
  could show as if the app had sent it.
- `error.data` of a 405 that the server drew is an `Error` after hydration too.
  It turned into text there.
- The warning about a Node module in browser code gives advice that fits a route
  file.

### lithent 1.31.0

- **`lithent/ssr` reports what differs.** In development `hydration` lists the
  texts and attributes that differ from the page and the elements that are left
  over. It only reported elements that were missing (#188).

### create-lithent templates (no package release)

- `basic`, `express` and `agent-app` now target `@lithent/router` `^0.9.0`.
- Their error pages show the text of `throw data('…', { status })`.

### @lithent/router 0.8.0

- **Server-only files.** Put `.server` before the extension of a file that must
  stay on the server (`tasks.server.ts`), or put it in a folder named
  `.server`, as in React Router. When browser code imports one, the dev server
  shows an error and the build fails, with the way from the route to the file.
  Until now such data went into the browser file without a word (#188).
  - **Upgrading:** an app whose browser code already imports a file with such a
    name stops building. That includes a file that has code for the loader and
    code for the page, and an `index.ts` that re-exports both, even where the
    build used to drop the server half. Split such a file in two.
  - A route file cannot have the name, because the browser gets every route
    file. For the URL `/reports/server`, name it `reports.[server].tsx`.
  - For types write `import type`. Workers are checked too.
  - Not checked: packages in `node_modules`, stylesheets and pictures, files read
    with `?raw` or `?url`, and tests under Vitest.
- When browser code imports a Node module such as `node:fs`, the warning of the
  build shows the way from the route to the import. It stays a warning.
- With `prerender`, a build that fails no longer writes pages.

### @lithent/lithent-vite 0.6.2

- The `onwarn` of an app's own Vite config runs again. The plugin set one too,
  and it replaced the app's.
- A production build no longer reports `deferRender` and `notifyStoreWrite` as
  imports that are always undefined. The router and `lithent/helper` ask for
  them only in case the app uses `lithent-concurrent`.

### create-lithent templates (no package release)

- `basic`, `express` and `agent-app` now target `@lithent/router` `^0.8.0`.
- `agent-app` keeps its data in `src/data/tasks.server.ts`, so the build stops
  when a page imports it.

## 2026-12-24

### @lithent/router 0.7.2

- `@lithent/router/axtape`: the `t` of a recorded redraw is on the clock of the
  tape, like the `t` of its clicks, answers and scrolls. It counted from the
  moment the adapter connected, 60 to 130 ms later in a small app, so a redraw
  seemed to come before the answer that caused it.
- The README explains how to hand a bug to an AI agent with
  `@lithent/router/axtape`. A [page with four
  bugs](https://superlucky84.github.io/lithent/ax-demo/) shows what an agent
  gets (#184).

### lithent 1.30.1 and lithent-concurrent 0.3.3

- **A prop that becomes `undefined` is removed**, and so is one that is left
  out. A redraw used to write the text: `aria-current="undefined"`,
  `href="undefined"`, `title="undefined"`. Now the attribute goes, and with it
  what the element had kept in a property: `className`, `htmlFor`, `checked`,
  `selected`, `indeterminate`, `value`, `defaultValue`, `valueAsNumber`,
  `popoverTargetElement` and the like. `null` and `false` are unchanged.
  - A field without its `value` any more is emptied once and then keeps what the
    user types: an `<input>` or a `<textarea>` shows no text, also when it has a
    `defaultValue` or came from the server, and a `<select>` shows no choice.
    `<input value={undefined}>` used to be emptied on every redraw.
  - An element without its `innerHTML` any more is empty. Children given next to
    the `innerHTML` are not drawn; give them only when there is no `innerHTML`.
  - Not undone, because the attribute has another name or there is none:
    `httpEquiv`, `acceptCharset` and the `text` of an `<option>`. Write
    `http-equiv` and `accept-charset`, and give an option its text as a child.
- When `className` goes and the element has a `class` too, or `checked` goes and
  it has a `defaultChecked`, the one that stays counts.
- `style={{ color: undefined }}` clears that property of the last draw. In
  `lithent-concurrent`, a longhand that takes the place of its shorthand
  (`border` by `borderColor`) is no longer cleared with it.
- `innerHTML` that takes the place of a child in the same redraw no longer
  throws `NotFoundError`.
- `htmlFor` on an element without that property, such as a custom element, is
  the attribute `for`. It was `htmlfor`.
- `lithent/ssr` leaves out a prop or a style property that is `undefined`, and
  writes `className` and `htmlFor` as `class` and `for`.
- The bundled skill (`dist/skills/lithent`) covers `@lithent/router/recorder`
  and race replay.

### @lithent/hmr-parser 0.3.1 and @lithent/lithent-vite 0.6.1

- In development, a component has the name of its export in tools such as
  `@lithent/router/axtape`. It was `Anonymous`, because the function given to
  `mount()` has no name. A default export has the name of its function, or is
  `default (/src/routes/home.tsx)` when that has none.
  A `displayName` you set is kept.

### @lithent/router 0.7.1

- `@lithent/router/axtape`: the `reason` of a recorded redraw is the app's own
  function and file, such as `update (/src/data/cart.ts)`. In a Vite dev server
  it was a part of the address of the pre-bundled `lithent`. The components of
  the router (`RouterProvider`, `Outlet`, `Link`, `Form` and the others) have
  their names.

### create-lithent templates (no package release)

- `basic`, `express` and `agent-app` now target `@lithent/router` `^0.7.0`. The
  template code is unchanged.

### @lithent/router 0.7.0

- New `@lithent/router/recorder` entry (#183): `createLithentRecorder()` adds
  navigations, loader and action calls, fetchers, blocked navigations, scroll
  positions, errors and agent tool calls to the tapes of `@axtape/core/recorder`.
  It is made for production: it keeps names, states, times, masked paths and
  masked error messages, never loader, form, query or argument values.
  `onError` is called once per error screen, so an app can export the tape
  there.
- With `@axtape/core` 0.4.0, `axtape repro tape.json --expect '#results=b'`
  replays such a tape and shows whether a race between loaders or fetchers is
  still there.
- Apps that do not import the new entry do not grow. An app that does grows by
  about 2 kB Brotli. The other entry points are unchanged.

## 2026-12-23

### create-lithent templates (no package release)

- All four templates now target `@lithent/lithent-vite` `^0.6.0`. `basic` and
  `express` also move to `@lithent/router` `^0.6.0` and `lithent` `^1.30.0`.
  The template code is unchanged.

### lithent 1.30.0

- `lithent/agent` now exports `registerAgentTool` and `registerAgentState`
  (plus the `RegisterAgentToolOptions` type). They register a tool or a state
  getter on a bridge outside a component mounter, for adapters such as
  `@lithent/router/agent`, and return a function that removes it (#176).
- The bundled skill (`dist/skills/lithent`) covers these helpers,
  `@lithent/router/agent`, and debugging with `@lithent/router/axtape` and
  the dev-server MCP bridge.
- The core, `lithent-concurrent` and the other entry points are unchanged.

### @lithent/router 0.6.0

- **Requires `lithent` `^1.30.0`** (0.5.0 accepted `^1.28.0`). Upgrade both
  packages together. The existing entry points are unchanged.
- New `@lithent/router/agent` entry (#176): `connectRouterAgent(router, bridge)`
  or `<RouterAgent />` shares the current route with AI agents through
  `lithent/agent`, and through WebMCP with `connectWebMCP(bridge)`. Agents
  read the location, params, validated search, navigation state and available
  routes, and get a `router_navigate` tool that can be limited to an allow-list
  (`allowRoutes`) or turned off.
- Routes opt in to more with `handle = defineRouteAgent({ ... })`. Loader and
  action data stay hidden until `exposeLoaderData` or `exposeActionData` allows
  them. `actions` turns route actions into tools; methods other than `GET` ask
  for approval unless `confirm: false`.
- New development-only `@lithent/router/axtape` entry (#182):
  `connectLithentAxtape()` or `<LithentAxtape />` adds Lithent details to
  [`@axtape/core`](https://www.npmjs.com/package/@axtape/core) tapes. It waits
  until navigation, fetchers, blockers and view transitions settle, records
  which components called `renew()`, and traces what an agent tool changed. It
  does nothing when `NODE_ENV` is `production`; load it inside a
  development-only branch to keep it out of production bundles.

### create-lithent 0.6.0

- New `agent-app` template (`--template agent-app`, #176): an Express SSR task
  board whose routes and actions people, WebMCP browser agents and a built-in
  `Cmd+K` Copilot share. Actions that change data ask for approval first. The
  Copilot has a demo mode without an API key and can call OpenAI-compatible
  or Anthropic endpoints with your own key.

### @lithent/lithent-vite 0.6.0

- New opt-in dev-server MCP bridge (#179): `lithentVitePlugin({ agentMcp: true })`
  or `lithentAgentMcpPlugin()` lets local coding agents list and call the
  running page's `lithent/agent` tools and read its state, over
  `/__lithent_mcp` or the `lithent-agent-mcp` stdio command. It works in
  standalone Vite and in Express `middlewareMode`, returns
  `@lithent/router/axtape` traces when connected, accepts loopback requests
  only, and adds nothing to production builds.
- A tool that needs approval (`confirm`) has no server timeout once the page
  starts it. The call ends when the user rejects it, the approved tool
  finishes, or the tab or dev server closes. Other tools keep
  `callTimeoutMs`.
- The page never starts a tool after its call has failed. An error says
  whether the tool did not start or may have run.

## 2026-12-17

### create-lithent templates (no package release)

- `basic` and `express` templates now target `@lithent/router` `^0.5.0`. The
  template code is unchanged.

## 2026-12-16

### lithent 1.29.1 / lithent-concurrent 0.3.2

- `h()` types: a component's props are checked against the props it
  declares, as JSX checks them. `h(App, { title: 'Hello' })` with
  `App = mount<{ title: string }>(...)`, as in the `lithent/ssr` README,
  failed with TS2345, and so did every `lmount` component and function
  components with typed props. Missing, mistyped and undeclared props are now
  type errors.
- Tags whose props are not known keep accepting any props: string tags,
  components without a props type, and casts such as `h(Comp as any, props)`
  or `h(Comp as never, props)`. Every tag accepts `key`.
- Projects with `strictFunctionTypes` off (for example `strict: false`) could
  pass any props to a component with a props type before. Those calls are now
  checked too, as JSX checks them: pass the declared props, or cast the
  component as above.
- Types only: runtime code and bundle sizes are unchanged.

## 2026-12-13

### @lithent/router 0.5.0

- `@lithent/router/server` now exports `createMemorySessionStorage` (plus
  `SessionStorage`, `MemorySessionStorageOptions`, and `Session.id`) for
  single-process, development, and test servers. Only a random session ID is
  stored in the browser cookie (avoiding the 4,096-byte cookie limit), with
  per-request JSON snapshot isolation, session-fixation protection, automatic
  TTL propagation from `createCookie` / per-commit `maxAge` & `expires`
  overrides (RFC 6265 aligned), expired-first sweep + read/commit LRU
  eviction (`maxEntries`, default `1000`), and immediate server-side removal
  on `destroySession`.
- Updated `createLithent/basic` and `createLithent/express` templates to
  `@lithent/router ^0.4.0` and synchronized the `lithentDocs` router guides
  (EN/KO) and `skills/lithent/reference/router.md` with 0.4.0 and memory
  session APIs.

### @lithent/router 0.4.0

- **SSR behavior change (#169).** On document requests, a non-redirect
  `Response` returned by the leaf GET/HEAD loader or the mutation action goes
  directly to the server adapter, even for a route with a component. In 0.3.0
  the router unwrapped the response into page data. To keep rendering HTML,
  replace `return Response.json(value, init)` with `return data(value, init)`
  or return a plain value. SPA navigations, `?_data=` requests and loader
  revalidation after an action still unwrap responses.
- Serve downloads and API responses from resource routes. Use
  `reloadDocument` on links and GET/POST forms for native requests. Route
  modules can export `headers` to control document headers.
- With `serverLoaders: true`, use named re-exports or explicit namespaces in
  route modules. The client build rejects bare `export *` because it cannot
  identify server-only exports.
- `href()` builds encoded URLs and checks route patterns and parameters
  against generated route types when available (#170).
- Use `useRevalidator()` to refresh route data and track pending work.
  `useBeforeUnload()` registers a browser listener for the component's
  mounted lifetime. The deepest matching `HydrateFallback` handles initial
  loading, with `RouterProvider`'s `fallbackElement` as a default (#171).
- `@lithent/router/server` now exports `createCookie` and
  `createCookieSessionStorage` with optional signing, key rotation and
  one-time flash values. Signing authenticates the contents without
  encrypting them (#172).
- Keep errors from skipped loaders during partial revalidation and hydration.
  A successful retry clears the error on the route that failed.
- Inspect matches, data, boundary errors, cache freshness, fetchers and blockers with
  `RouterDevtools` from `@lithent/router/devtools`. Load it inside a
  development-only branch to keep it out of production bundles (#172).

## 2026-12-12

### lithent 1.29.0: `lithent/agent` and `lithent/live`

- New `lithent/agent` entry: `agentAction` and `agentState` declared in a
  component's mounter are shared by people (the returned function is the UI
  handler) and AI agents (`bridge.callTool`, `bridge.getState`). Bridges list
  the actions as JSON Schema tools, check arguments (`INVALID_PARAMS` with
  details), never throw, and can ask a confirm handler first (`confirm: true`).
  `<AgentScope>` gives a subtree its own bridge; `scopeId` names tools
  `scope__name`. `connectWebMCP(bridge)` mirrors the tools into the browser's
  WebMCP context (opt-in). About 2.3 KB brotli.
- New `lithent/live` entry: `mountLive` runs widget code an LLM wrote (a
  function body using `fTags`/`lTag`, no build) in an
  `iframe sandbox="allow-scripts"` with a CSP that blocks the network, and
  exposes its actions and state through the same `AgentBridge`. The sandbox
  runtime is a separate `lithent/live/runtime` string (no request needed).
  Errors come back with a `hint` for the model; `updateProps` keeps the
  widget's state; `autoResize` and `theme` fit it into the page;
  `mode: 'direct'` runs trusted code in a shadow root; `defineLiveElement()`
  registers `<lithent-live>`. Host about 5 KB, runtime about 8.5 KB brotli.
- Docs: Agent-Native Components and Generative UI guides (English and Korean)
  with an interactive playground; the bundled skill (`dist/skills/lithent`)
  and `lithent-agent-addon.md` describe both, including the code convention
  for generated widgets.
- The core and `lithent-concurrent` are unchanged.

## 2026-12-11

### create-lithent templates (no package release)

- `express` and `basic` templates now target `@lithent/router` `^0.3.0` and
  configure `tsconfig.json` `rootDirs` / `.gitignore` for `+types` route type
  generation.
- `express` SSR template now uses `<Meta />`, `<Links />`, `<Scripts />`,
  route `meta` exports, and `context.headers` forwarding in `entry.server.tsx`.

### @lithent/router 0.3.0

- **Non-navigation mutations & loads (`useFetcher`, #160)**: Added
  `useFetcher<T>({ key? })` (with `<fetcher.Form>`, `fetcher.submit`,
  `fetcher.load`, and reactive `state` / `data` / `form*` getters) and
  `useFetchers()` (plus bound versions on `createRouterHooks(router)`).
  Supports concurrent independent fetchers, `{ key }` state sharing across
  components, non-GET `staleTime` cache invalidation and active loader
  revalidation, and 0B tree-shaking when unused.
- **Route type generation (`+types`, #161)**: `@lithent/router/vite` now
  automatically generates `.lithent-router/types/<route-dir>/+types/<file>.d.ts`
  from `routes.ts` / `flatRoutes()` (configurable via `typegen: false | { outDir }`),
  exposing `Route.LoaderArgs`, `ClientLoaderArgs`, `ActionArgs`,
  `ClientActionArgs`, `MiddlewareArgs`, `ClientMiddlewareArgs`,
  `ShouldRevalidateFunctionArgs`, `ComponentProps`, `ErrorBoundaryProps`, and
  `MetaArgs` with 0B runtime overhead. Added `lithent-router typegen` CLI and
  programmatic `generateRouteTypes()` / `runTypegen()`.
- **Navigation controls (`shouldRevalidate` & `useBlocker`, #162)**: Added
  route-level `shouldRevalidate(args)` to opt out (`false`) or force (`true`,
  bypassing `staleTime`) loader revalidation while keeping explicit
  `router.invalidate()` unconditional, and `useBlocker(shouldBlock)` to
  intercept `<Link>`, `navigate()`, GET `<Form>`, and browser back/forward
  (`POP`) transitions with `state`, `location`, `proceed()`, and `reset()`.
- **Route middleware & typed `context` (#163)**: Added `createContext<T>()`,
  `RouterContextProvider`, server `middleware` (parent → child onion execution
  in `createStaticHandler().query()`, propagating response headers onto
  `context.headers` and `?_data=` responses, and AST-stripped from client
  bundles when `serverLoaders: true`), and browser `clientMiddleware`
  (running on navigations, `<Form>`, and `useFetcher`).
- **Static prerendering (SSG), View Transitions & Hash History (#163)**: Added
  `lithentRouter({ prerender })` and programmatic `prerenderRoutes()` /
  `collectStaticPaths()` emitting `<path>/index.html` and
  `<path>/index.data.json`, `viewTransition` support across `<Link>`,
  `<NavLink>`, `<Form>`, `navigate()`, and `submit()` with
  `useViewTransitionState(to)`, and `createHashRouter()` /
  `createHashHistory()`.
- **Declarative `<Scripts />` & CSP `nonce` propagation**: Added `<Scripts />`
  for root `Layout` to emit `window.__lithentRouterState`, matched route
  `<link rel="modulepreload">` tags, and the client entry module script with
  zero-warning hydration and 0B tree-shaking when unused. Passing `nonce` to
  `<StaticRouterProvider>` propagates the default CSP nonce to both
  `<Scripts />` and `<ScrollRestoration />`.
- **Docs & agent skill sync**: Updated the `lithentDocs` router guides (EN/KO)
  and `skills/lithent/reference/router.md` to cover all 0.2.0–0.3.0 features.
  `ROUTER_TYPICAL` bundle size is **9,199 / 9,500B** Brotli (301B headroom);
  core bundles remain unchanged (0B).

## 2026-12-07

### create-lithent templates (no package release)

- express and basic templates now target `@lithent/router` `^0.2.0` and
  `lithent` `^1.28.0` after the 2026-12-07 joint release.

### lithent 1.28.0

- `lithent/helper` `<ErrorBoundary>` accepts `resetKeys?: readonly unknown[]`
  to automatically reset an active fallback error state when any key changes
  (compared via `Object.is`, #155). Base and concurrent core bundles remain
  unchanged (0B core impact).
- The agent skill's `SKILL.md` shows the package version again. Since 1.25.3
  its front matter said `version: { { VERSION } }`: a formatter had rewritten
  the placeholder, and the build no longer replaced it. The build now fails
  when a placeholder is left in a built skill file.

### @lithent/router 0.2.0

- **Route `action` & `<Form>` (#149)**: Added route `action`, `clientAction`
  (with `serverAction()`), `hasServerAction`, `<Form>`, `useSubmit()`,
  `useActionData(routeId?)`, `submit(router, target, options)`,
  `RouteProps.actionData`, and `useNavigation().state === 'submitting'`
  (`formMethod`, `formAction`, `formEncType`, `formData`). Supports `?index`
  disambiguation (including across pathless layouts), 405 error handling,
  `staleTime` cache invalidation and loader revalidation, full-document SSR
  POST (`action` → cookie-preserving GET loaders, `actionData` hydration),
  `?_data=` POST JSON responses (preserving custom headers like `Set-Cookie`),
  and AST stripping of `action` exports in client builds when
  `serverLoaders: true`. Tree-shakes `<Form>`, `useSubmit`, `useActionData`,
  and `submit` to 0B when unused (`ROUTER_TYPICAL` 8,463 / 8,500B).
- **Server-only `loader` & `clientLoader` (#151)**: Opt-in
  `lithentRouter({ serverLoaders: true })` strips server `loader` and
  server-only imports from client bundles via AST analysis, batches client
  navigations through `?_data=` requests handled directly by
  `createStaticHandler().query(request)`, and supports `clientLoader` and
  `clientLoader.hydrate = true` with HMR/HDR.
- **Route `meta` / `links` & `<Meta />` / `<Links />` (#150)**: Deepest-match
  `meta` resolution and root-to-leaf deduplicated `links` rendering across SSR,
  hydration, client transitions, and Vite HMR.
- **Search validation, loader cache, and intent preload (#152)**: Added
  `validateSearch` (plain functions and Standard Schema v1) with
  `useRouteSearch(id)`, `staleTime` LRU loader caching with
  `router.invalidate(routeId?)`, and `router.preloadRoute(to)` /
  `<Link preload="intent" | "render" | "none" />`.
- **Multi-router support (#153)**: Added `createRouterHooks(router)` and
  `<RouterProvider isolated />` so independent memory routers can coexist with
  the main document router.
- **Concurrent alias propagation (#154)** & **ErrorBoundary cleanup (#155)**:
  `@lithent/router/vite` now includes `'lithent'` alongside `'@lithent/router'`
  in `ssr.noExternal` and Vitest `test.server.deps.inline` so `lithent/ssr`,
  `lithent/helper`, and `lithent/test` follow `/^lithent$/` →
  `lithent-concurrent` aliases; route error boundaries now reset via
  `<ErrorBoundary resetKeys={[state.location]}>`.
- Requires `lithent` ^1.28.0.

## 2026-12-03

### create-lithent templates (no package release)

- express and basic run on `@lithent/router` ^0.1.0. express uses framework
  mode with `flatRoutes()` and server rendering; basic uses data mode, with
  framework mode ready in comments. The basic, express and widget templates
  use `@lithent/lithent-vite` ^0.5.0.
- Docs: Router, Routes from files and Server rendering guides (English and
  Korean).

### @lithent/router 0.1.0 (new package)

- Nested routes, data loaders, error views and code splitting, following
  React Router 8: route objects, route modules (`default`, `loader`,
  `ErrorBoundary`, `HydrateFallback`, `Layout`, `handle`), `RouterProvider`,
  `Outlet`, `Link`, `NavLink`, `ScrollRestoration` and read functions that run
  once in setup. Works on `lithent` and `lithent-concurrent`, where the next
  screen is built with `deferRender`.
- Framework mode: `src/routes.ts` with `route`/`index`/`layout`/`prefix`,
  `flatRoutes()` from file names, and a Vite plugin that splits every route
  into its own chunk. In development, editing a route module keeps the page:
  its components update by HMR, its `loader` and `handle` go into the
  router, and the screen's loaders run again when the loader, the handle or
  a file the module imports changes (with `@lithent/lithent-vite` 0.5.0).
- Server rendering: `createStaticHandler`, `StaticRouterProvider`,
  `serializeHydrationData`, `routeAssets`, and `@lithent/router/node` for
  Express, Fastify, Koa and `node:http`.
- Requires `lithent` ^1.27.1; `lithent-concurrent` works when aliased to
  `lithent`. `vite` ^8 is an optional peer, used by `@lithent/router/vite`.

### lithent 1.27.1 / lithent-concurrent 0.3.1

- A redraw no longer clears `<input>` elements without a `value` prop. Both
  cores set `el.value` on every update of an input, so an uncontrolled text
  field lost what the user typed, a file input lost its selection and a
  checkbox's value went from `"on"` to `""` whenever the component around it
  redrew. Now only an input with a `value` prop, now or in the previous
  render, is synced; `value={0}` shows `"0"` and `null`/`undefined` show an
  empty field. Controlled inputs still return to their value on every redraw.

### @lithent/hmr-parser 0.3.0 / @lithent/lithent-vite 0.5.0

- The HMR transform now leaves library code alone: files in `node_modules`
  are never transformed, and by default only files under the project root
  are. A workspace-linked library's build was taken for app components and
  wrapped, which broke its hydration in development. To transform source
  outside the root (a sibling package in a monorepo), list it in `include`.
- Another Vite plugin can take over exports of a module through
  `api.lithentHmr` (`LithentHmrApi`): those exports are left out of the hot
  update's export check (`ignoredExports` in `@lithent/hmr-parser`), and its
  code is appended to modules that accept their own updates. The coming
  `@lithent/router/vite` uses it so that editing a route module keeps the
  page instead of reloading it.
- `@lithent/lithent-vite` 0.5.0 depends on `@lithent/hmr-parser` 0.3.0.

## 2026-11-30

### lithent 1.27.0 / lithent-concurrent 0.3.0

- Added low-level 3-mode `onRenderError` core hook (`RenderErrorHook`) to both
  `lithent` and `lithent-concurrent`, and React-style `<ErrorBoundary>`
  (`ErrorBoundaryProps`) in `lithent/helper` supporting normal JSX children,
  `reset()`, nested/sibling boundaries, tree-shaking when unused, and SSR
  `renderToString` / `hydration` flush.
- Fixed an `updateCallback` slot (`upS`) rollback bug in both cores so
  `updateCallback` is not skipped after a failed render.
- Preserved inline SVG namespaces during initial rendering and updates,
  including HTML content inside `foreignObject` and nested SVG elements.
- `lithent/ssr` preserves form values and preformatted line breaks on first
  paint and reuses table rows, columns and event targets during hydration.
  Distribute the full `ssr/dist` directory when copying ESM files by hand.
  Bundlers can drop the option HTML parser from hydration-only clients.
- Cleaned up internal base core helpers without removing features, keeping
  base UMD brotli under the 4,900B guard while adding `onRenderError` and SVG
  namespace preservation.

### Template toolchain

- `@lithent/lithent-template-parser` 0.1.4 preserves JavaScript regular
  expressions, division, callback bindings and meaningful template text.
  Invalid directives, duplicate attributes and comment-only expressions
  now produce diagnostics at their original source positions.
- `@lithent/lithent-template-vite` 0.2.1 propagates template diagnostics and
  source maps through the Vite build. `@lithent/lithent-vite` 0.4.2 picks up
  the updated plugin through its pinned workspace dependency.

## 2026-11-29

### lithent 1.26.2: recovering from component errors

- A component that throws while its parent or another ancestor redraws no
  longer leaves the app stuck. Before, every later update failed with an
  internal `Cannot read properties of undefined (reading 'type')`, even after
  the cause was gone, until the page was reloaded. Now the failed update leaves
  the screen as it was, the error is reported as before (an uncaught error from
  the redraw), and the next update draws normally with component state kept.
- An update that throws no longer cleans up components that stay on screen,
  and no longer takes keyed rows out of the DOM before it fails. Changes to the
  previous tree and to the screen wait until the whole update has been worked
  out, as the concurrent core already does.
- Cleanups of components an update replaces or removes now run after the
  update has been worked out, just before the DOM changes: after the setup of
  components the same update creates. This is the order `lithent-concurrent`
  has always used.
- Size: base brotli 4,774 → 4,880B; the core is now described as ~4.9KB.
  Speed on the official benchmark (Mac, Chrome 158): weighted total +0.07%
  (95% [−0.98%, +1.08%]); script time +1.5%, about 0.1ms per 1,000-row
  operation. Details: `docs/render-error-recovery` and
  `docs/benchmark/RENDER_ERROR_RECOVERY_OFFICIAL_RESULTS.md`.
- `lithent-concurrent` stays at 0.2.8: it already recovered from these errors;
  the only shared change is an optional field in an internal type.

## 2026-11-27

### lithent 1.26.1

- Automatic JSX preserves the parent DOM element when its single child
  changes between `null` or `undefined` and an element. This lets CSS
  transitions continue on the parent when a conditional child appears.
- Server rendering keeps void elements such as `<br />` self-closing when
  their child slot is empty.

## 2026-11-20

### lithent 1.26.0: `lithent/test`

- New `lithent/test` entry for component tests: `render` renders into a
  container attached to the document, `await act(fn)` runs `fn` and waits until
  lithent has drawn everything it caused, and `cleanup` takes the rendered
  trees down (automatically after each test when the runner exposes
  `afterEach` as a global).
- `act` waits for renders started by `renew()`, `lithent/helper` stores and
  `mountCallback`s, and, with `lithent` aliased to `lithent-concurrent`, for
  `deferRender` work the scheduler splits across tasks. It keeps working under
  fake timers.
- No dependencies. Queries and events come from `@testing-library/dom` and
  `@testing-library/user-event`, which work as they are on the DOM lithent
  renders. ESM and CommonJS builds with declarations; the core and its size
  are unchanged.
- Docs: a new Testing guide (English and Korean). The bundled agent skill
  (`dist/skills/lithent`) and `lithent-agent-addon.md` describe the same
  workflow, including asserting only after `await act(...)`.
- `lithent-concurrent` stays at 0.2.8: `lithent/test` imports the bare
  `lithent`, so an app that aliases it to `lithent-concurrent` gets the
  concurrent-aware waiting without a new concurrent release.

### create-lithent templates (no package release)

- The SPA and widget templates require `@types/node ^22.12.0` instead of
  `^20.19.0`, so `npm install --save-dev vitest` (Vitest 5 wants
  `@types/node` 22 or later) installs without a peer conflict. The supported
  Node versions are unchanged.

### lithent 1.25.12 / lithent-concurrent 0.2.8

- A root component that renders `<html>` stays on the page through repeated
  replacements. Inserting such a root replaced the page's `<html>`, but the
  root kept the detached element as its wrapper, so the next replacement
  emptied the live document and inserted the new one nowhere, with no error.
  This showed up as a blank page after the second HMR edit of the SSR
  template's `src/layout.tsx` (the first, for a root attached with `render`
  instead of `hydration`). Both cores now move the wrapper to the new `<html>`.
- Base core: brotli 4,763 → 4,774B (budget 4,800). Concurrent: 6,667 →
  6,690B. No public API change.
- New regression tests for repeated HMR replacements of an `<html>` root on
  both cores: attached with `render` (`devHelper`) and with `hydration`
  (`lithent/ssr`).

### @lithent/hmr-parser 0.2.6 / @lithent/lithent-vite 0.4.1

- Edits to modules without components now reach the page. A store module, an
  entry that only calls `render`, or an entry that only calls `defineElement`
  still got an `import.meta.hot.accept()` call, guarded only at runtime. Vite
  finds accept calls in the source, so it treated these modules as handling
  their own updates and stopped there, while the browser, where accept never
  ran, dropped the update: no change and no reload. The accept handler is now
  generated only for modules with components. A store edit reaches the
  importing component without a reload, and an entry edit reloads the page,
  as the plugin README describes.
- `@lithent/lithent-vite` has no code change; it is released to depend on
  `@lithent/hmr-parser` 0.2.6. The generated templates' `^0.4.0` range picks
  it up.
- Browser tests: a new HMR check fails when a save keeps HMR busy (updates,
  reloads, Lithent HMR warnings or DOM changes that do not stop within
  8 seconds), across ten edit scenarios on both cores. An injected endless
  replacement that logs nothing is caught by its DOM changes.

### create-lithent 0.5.0

- New `widget` template: a lithent component registered as a Custom Element
  with `lithent/element`, for embedding in any website with one `<script>` tag.
  The build writes a self-contained `dist/<project-name>.js` (about 6 KB brotli
  for the demo, lithent included), an ES module build, and a demo host page
  that uses the widget only through attributes, properties and DOM events. It
  fails when the bundle passes a 10 KB brotli budget.
- Name a built-in template with `--template ssr`, `spa` or `widget`, and pick
  "Widget (Custom Element)" from the prompt. Other `--template` values are
  paths, GitHub shorthands or URLs as before; use `./widget` for a local folder.
- The package no longer ships compiled copies of the SPA template's
  TypeScript files under `dist/basic/`.

The generator downloads templates from `main`, so the widget template is also
available to earlier versions through
`--template https://github.com/superlucky84/lithent/tree/main/createLithent/widget`
once merged; the short name and the prompt choice need 0.5.0.

## 2026-11-13

### lithent 1.25.11

- `lithent/ssr`: hydration no longer crashes when the server HTML and the
  browser's tree differ. An element missing from the server HTML stopped
  hydration with "Cannot read properties of undefined (reading
  'addEventListener')", and every sibling after it lost its pair. It is now
  created in the browser, put in its place and reported with `console.warn`.
  Server nodes the tree has no place for, such as a loader script or a node a
  browser extension added, stay in place as before.
- `lithent/ssr`: a text that was empty on the server now updates after
  hydration. The server HTML has no node for it, so its changes were dropped.
- `lithent/ssr`: texts with an empty node between them (`{'x'}{false}{name}`)
  keep their second part after hydration, and camelCase SVG tags such as
  `linearGradient` pair with their server node.
- Only `lithent/ssr` changes: the core, its bundle size and
  `lithent-concurrent` are unchanged.

### lithent 1.25.10 / lithent-concurrent 0.2.7

- JSX types: components accept JSX children and a list `key` without
  declaring them in their props. TypeScript 5.8 and later checked JSX
  children against the component props type, so
  `<Card title="t"><p /></Card>` failed with TS2322 when `Card` was typed
  with `mount<{ title: string }>`; a `key` on a component in a list failed on
  every TypeScript version. Both now come from `JSX.IntrinsicAttributes`.
- Components created without a props type keep accepting any props, and
  `ReturnType<typeof mount>` still accepts them. Typed components still
  reject wrong, missing and unknown props.
- Types only: runtime code and bundle sizes are unchanged.

### create-lithent 0.4.1

The generator downloads its templates from `main`, so the template changes
below reach every `npx create-lithent` run, including 0.4.0, once they are
merged. This release updates the package README.

- Both templates (SPA and Express SSR) start with a local recipe catalog
  instead of the Pokémon demo: no external API, trademarks or image assets.
  It shows `mount` + `renew()` next to `lmount` + `lstate`, closure state for
  search and sorting, a shared favorites store, and real `href` links with
  client-side navigation.
- Express template fixes:
  - Hydration works again. The page glob `*.(tsx|mdx)` matched nothing under
    Vite 8, so server-rendered pages never became interactive.
  - Concurrent requests no longer render each other's preload data.
  - Query values embedded in the page's loader script are escaped, closing a
    `</script>` injection.
  - A fixed route segment wins over a parameter (`/blog/:slug` before
    `/:category/:recipe`) on the server and the client alike.
  - Unmatched addresses show the Not Found page with HTTP 404 in development
    as well as in production.

## 2026-11-11

### lithent 1.25.9

- Reduce the base bundle from 4,901B to 4,763B Brotli (12,827B to 12,402B
  raw) without changing behavior or the public API: single-use helpers and
  unused code in the core are folded into their callers, and the UMD output
  drops redundant parentheses. The size budget is lowered from 4,953B to
  4,800B.
- In a local Mac run of the official js-framework-benchmark runner with the
  existing listed app, weighted total time changed by −0.31% (95% interval
  −1.38% to +0.76%) and script time by −1.64% (−2.66% to −0.62%) against
  1.25.8. Replacing all rows was 2.4% faster. Memory stayed within 0.5%.
  These are local comparison results from one session, not published
  upstream rankings; see the
  [measurement record](./docs/bundle-size/IMPLEMENT.md#phase-6--mac-공식-러너-확인-done)
  for the measured revisions and limits.
- Source maps stay linked from the bundles. This release adds no public API.
  lithent-concurrent remains at 0.2.6.

## 2026-11-10

### lithent 1.25.8

- Reduce component creation work and draw Fragment, list and component
  children directly into their parent, avoiding intermediate DOM fragments.
  Ordinary string tags also take a shorter virtual-node creation path.
- In a local Mac run of the official js-framework-benchmark runner, weighted
  total time fell 2.33% and script time 4.92% against 1.25.7 with the existing
  listed app. Memory stayed within 0.3%. These are local comparison results,
  not published upstream rankings; see the
  [measurement report](./docs/benchmark/MEMO_FREE_ROWS_OFFICIAL_RESULTS.md#결정-뒤-적용한-것-2026-11-10)
  for the measured revision and limits.
- The base bundle is 4,901B Brotli, within the existing 4,953B budget.
  This release adds no public API. lithent-concurrent remains at 0.2.6.

## Unreleased — Vite 8

### lithent 1.25.7 / lithent-concurrent 0.2.6

- Rebuild both cores and the bundled subpaths with Vite 8 / Rolldown while
  preserving the previous JavaScript browser targets and public APIs. The
  runtime source is unchanged from the preceding cleanup recovery releases.
- See the [migration report](./docs/benchmark/VITE8_MIGRATION_RESULTS.md) for
  bundle measurements and validation. Local CPU diagnostics do not establish
  a general runtime speed improvement.

### Toolchain packages

- `@lithent/lithent-vite` 0.4.0, `@lithent/lithent-template-vite` 0.2.0 and
  `@lithent/lithent-mdx` 0.3.0 require Vite `^8.0.0`. This drops Vite 5
  support for these plugin versions. Keep the preceding plugin release when
  using Vite 5, or upgrade Vite and the plugins together. Vite 8 requires
  Node `^20.19.0 || >=22.12.0`.
- Use native Oxc JSX transforms and Rolldown dependency scanning. Preserve
  classic JSX without development DOM props, automatic JSX, mixed TSX and
  templates, JSON/CSS template loaders, and ESM/CommonJS package entry points.
- `@lithent/hmr-parser` 0.2.5 and `@lithent/lithent-template-parser` 0.1.3
  contain rebuilt artifacts from the new toolchain; parser APIs are unchanged.

### create-lithent 0.4.0

- Correct the repository URL used to validate release provenance.
- Generate SPA and Express SSR projects using Vite 8 and matching plugin/core
  versions. Both templates declare Node `^20.19.0 || >=22.12.0`.
- Bound Tailwind scanning to the declared template content paths and keep the
  SSR stylesheet filename compatible with the server's asset lookup.

## 2026-11-07

### lithent 1.25.6 / lithent-concurrent 0.2.5

- Continue unmounting after a cleanup throws: run the remaining component,
  child and sibling cleanups, remove retired DOM and release automatically
  managed component entries. Failed cleanups are not run again on disposal
  retries or reentry. Custom elements can reconnect with a fresh instance.
- Compatibility note: cleanup failures are reported after teardown through
  `reportError`, with an asynchronous throw fallback when it is unavailable
  or fails. A `try/catch` around destroy no longer receives cleanup failures
  synchronously. The original thrown value is preserved.
- The base cleanup recovery allowance is 28B Brotli, bringing its budget to
  4,953B. The concurrent and element budgets are unchanged.
- Preserve the JSX intrinsic key/value types while allowing ESM and CommonJS
  declaration graphs, including both cores, in one strict TypeScript program.
  Merged declarations previously reported duplicate index signatures.

### Toolchain packages

- `@lithent/hmr-parser` 0.2.4, `@lithent/lithent-mdx` 0.2.7 and
  `@lithent/lithent-vite` 0.3.5 provide real `.cjs` entry points alongside
  ESM and the existing browser UMD files. CommonJS consumers previously
  received an empty namespace from the declared `.umd.js` entry points.
- These packages and `@lithent/lithent-template-parser` 0.1.2 expose separate
  ESM/CommonJS declaration graphs. `@lithent/lithent-template-vite` 0.1.2
  adopts the updated parser dependency and remains ESM only.

### Release automation

- These are the first versions published from CI. After every check passes
  on `main`, CI publishes only packages whose version was bumped. It uploads
  the exact archives it tested, using npm Trusted Publishing (OIDC) with
  provenance, and tags each package at the commit it was built from.
- `lithent` 1.25.6 was published from the #104 merge commit. The other six
  packages were published from the #105 merge commit, which changed only
  release scripts. `create-lithent` stays at 0.3.4.
- npm can take over a minute to serve a new version after accepting it.
  Publishing and tag recording now wait up to five minutes for it instead of
  25 seconds (#105).
- Release candidate checks exempt only first-party packages from pnpm's
  minimum release age, so a sibling published minutes earlier can be
  installed. Third-party packages keep the age gate (#105).

See the [GitHub release](https://github.com/superlucky84/lithent/releases/tag/lithent%401.25.6)
and [RELEASING.md](./RELEASING.md).

## 2026-11-02

### lithent 1.25.5

- Reduce keyed-list matching and DOM placement work when rows retain their
  keys and order, and return a reused identical virtual node without diffing
  it again. Ordinary element props also skip the pending custom-element check.
- In a local Mac run of the official js-framework-benchmark runner, weighted
  total time fell 2.59% and script time 6.84% against 1.25.4, using the same
  cached-row app and 580 samples across two execution orders. Partial updates
  were 9.21% faster and selection 12.91% faster. These are local comparison
  results, not published upstream rankings; see the
  [measurement report](./docs/benchmark/POSITIONAL_KEYS_OFFICIAL_RESULTS.md).
- Compatibility note: the base core returns a reused identical nonempty
  virtual node before its usual comparison, so that comparison no longer
  re-reads its children getter. Do not depend on getter side effects when
  returning a cached virtual node. Keep keys stable during a
  reconciliation; changing an existing node's `props.key` or key getter result
  from an update callback is not a supported way to change row identity. To
  change identity, render a new node with the new key.
- The base bundle is 4,925B Brotli, up 108B from 1.25.4. The size budget is
  4,925B. This release changes only the base core; lithent-concurrent remains
  at 0.2.4.

## 2026-10-31

### lithent 1.25.4

- Clear a list of component or Fragment rows in one DOM operation when the
  list is all of its parent element's content. Removing 1,000 component rows
  now takes one DOM removal instead of 1,000; on a benchmark app with a
  component per row, clearing 1,000 rows was 7.8% faster (script time 10.4%).
  Lists of plain elements were already cleared this way and are unchanged.
- Stop deleting a node that other code put in place of one of a list's
  elements. When a whole list was removed, the renderer cleared its parent if
  it had the same number of children as the list, without checking that they
  were the same nodes. It now clears the parent only when its children are
  exactly the list's nodes, and otherwise removes them one by one.
- The base bundle is 4,817B Brotli (budget 4,824B).

### lithent-concurrent 0.2.4

- Include the list removal changes above.

## 2026-10-27

### lithent 1.25.3

- Stop treating a portal's target container as a sibling element (#100). A
  portal near other nodes could throw `NotFoundError` on insert, drag its
  target into a keyed list on reorder, delete its siblings when removed, fail
  to show a node that replaced it, or remove its target from the document when
  a parent component or keyed row was deleted. Deleting a portal now clears
  only its children and keeps the target.
- Create virtual nodes with one shared object layout. On the same benchmark
  app, total time fell 5.9% and script time 14.4% across all nine actions,
  while 10k-row memory rose 2.5% (+0.68 MB).
- Compatibility note: virtual nodes now always carry their common fields, some
  set to `undefined`, so code that inspects them with `Object.keys` or `in`
  sees more keys. Rendering behavior is unchanged.
- Compatibility note: the UMD and CJS builds no longer tag their exports object
  as a module, so `Object.prototype.toString.call(lithent)` returns
  `[object Object]` instead of `[object Module]`. Named exports are unchanged.
- Shrink the base UMD build with syntax-only minification. The base bundle is
  4,819B Brotli; its budget is now 4,824B.
- Document the native DOM event contract that event props follow; see
  [events.md](./skills/lithent/reference/events.md).

### lithent-concurrent 0.2.3

- Include the portal fixes above (#100).

See [RELEASING.md](./RELEASING.md) for the two-package publication order,
[NODE_SHAPE_RESULTS](./docs/benchmark/NODE_SHAPE_RESULTS.md) for the node
layout benchmark and
[BUNDLE_SIZE_RESULTS](./docs/benchmark/BUNDLE_SIZE_RESULTS.md) for the build
size changes.

## 2026-10-16

### lithent 1.25.2

- Keep each reused component attached to its actual parent when its own
  render changes tags, becomes empty, or inserts multiple nodes (#99).
- Render hoisted or shared element/component nodes safely in multiple places,
  with separate component instances and the correct props for each position.
- Compatibility note: components created outside a diff, including a top-level
  `h(Comp, props)` before `render`, now receive shallow copies of props and
  children. `componentUpdate(originalProps)()` no longer finds those instances
  and returns `false` without a warning. Use the instance's `renew()` or
  `useRenew()` for updates; external data must also be passed into the instance,
  for example through a parent that renders fresh props. Calling `renew()` alone
  does not synchronize the original props object. See the
  [props guide](https://superlucky84.github.io/lithent/#/guide/props).
- Preserve keyed identity and input focus through lists with empty or mixed
  keyed/unkeyed children, reorders, and rows that redraw themselves.
- Run renewals raised during a flush, including a new child's mount callback
  renewing a parent that has already rendered.
- Resume already queued updates after a render throws without requiring a new
  `renew()`, while still reporting the original error.
- Set up components created inside new component output once, avoiding duplicate
  instances and HMR registration. Release retired component output so previous
  render trees can be collected.
- Accept `true` as an empty child in public types, matching runtime behavior.
- Reduce render, diff, and hook overhead while keeping the base bundle within
  its size budget. Preserve the parent-getter scopes used for VDOM reclamation.

### lithent-concurrent 0.2.2

- Include the reused-node, component-instance, keyed-list, focus, and renewal
  fixes above (#99), along with the shared public type fix for `true` children.
- Resume queued sync and low-lane work after render errors. Low-lane errors also
  finish pending `whenIdle()` waits, even when no render entries remain.

See [RELEASING.md](./RELEASING.md) for the two-package publication order and
[the benchmark report](./docs/benchmark/EDGE_OFFICIAL_RESULTS.md) for the
same-app rendering comparison against 1.25.1.

## 2026-10-15

### lithent 1.25.1

- Unmount a component that is replaced by a fragment with the same number of
  children. The DOM was already correct, but unmount callbacks never ran (#98).
- Insert a fragment or component replaced inside an unkeyed array at its own
  position instead of after the array's last item (#98).
- Remove old items when an unkeyed array becomes keyed, or when a key had
  appeared twice (#98).
- Add structural render matrix and seeded fuzz suites that check every update
  against independently built HTML and the expected mounted instances.

### lithent-concurrent 0.2.1

- Include the three structural render fixes above (#98).
- Insert next to a newly added sibling at the right position. A sibling built
  ahead of the commit was used as the anchor, so the insert fell back to
  appending at the end (#98).

## 2026-10-12

### lithent 1.25.0

- Add nine lifecycle APIs and their types to `lithent/helper`: owner scopes,
  latest tasks, activity scopes, scoped tasks, retained views/hosts, and render
  boundary helpers. Activity work stops on hide; instance work can continue;
  stale task results cannot reach observers (#96).
- Preserve a hidden view's state and DOM. Freezing native child updates with
  `freezeChildren: true` requires `lithent-concurrent ^0.2.0`.
- Fix stateless components rendering twice on first mount and restore the
  parent component's hook context after nested component construction (#95).
- Fix HMR replacement loops, instance cleanup, and parent state preservation
  in `lithent/devHelper`. Use `@lithent/lithent-vite ^0.3.4` for the matching
  transform and bootstrap fixes.
- Add English/Korean lifecycle guides and the retained-editor example.
- Build Custom Element declarations before the documentation site, avoiding
  a parallel-build race that failed fresh CI runs with TS7016.
- Build SSR and the remaining shared runtime declarations before toolchain
  checks, including the template plugin's SSR regression test. Check root
  build manifest changes through the docs deployment workflow as well.

`lithent/helper` and `lithent/devHelper` ship inside this package. Their private
workspace versions are 0.22.0 and 0.21.1; publish only `lithent` for these entries.

### lithent-concurrent 0.2.0

- Add render boundaries that pause native child renews and parent diffs for
  retained views, while keeping the default core's behavior (#96).
- Include the stateless component and hook-context fixes from the base core
  (#95).
- Require `lithent ^1.25.0` for the matching shared helper and development
  helper. Continue to alias only the bare `lithent` import.

### @lithent/hmr-parser 0.2.3 / @lithent/lithent-vite 0.3.4

- Fix stable component proxies, stateless/default/nested component detection,
  direct calls, mixed exports, render disposal, and repeated HMR updates (#95).
- Require `lithent ^1.25.0` in the Vite plugin so generated HMR code uses the
  matching `lithent/devHelper` contract.
- Publish the Vite plugin with the updated HMR and template plugin dependencies.
- Fix the Vite plugin's declaration output path and keep its template option
  type import on the public package entry, so packed TypeScript consumers can
  resolve both declarations.
- Emit explicit relative declaration paths for the HMR/template toolchain,
  so ESM TypeScript consumers can use Node16/NodeNext resolution without
  `skipLibCheck`.

### @lithent/lithent-template-parser 0.1.1 / @lithent/lithent-template-vite 0.1.1

- Preserve JavaScript expressions, directive behavior, generated element
  semantics, and source text while compiling templates (#97).
- Publish the template Vite plugin with the fixed parser dependency.

See [RELEASING.md](./RELEASING.md) for the build, validation, publication order,
and documentation deployment commands.

## 2026-10-09

### lithent 1.24.1

A packaging fix. No runtime code changes; the ESM and UMD bundles are the same
as in 1.24.0.

- Fix `require('lithent')` and `require` of every subpath. The `require` entry
  was a `.js` UMD file inside a `"type": "module"` package, so Node.js read it
  as an ES module. On Node.js 24 the call returned an empty object and
  `mount`, `useRenew` and the rest were `undefined` (#92). Each entry now ships
  a `.cjs` bundle, and `main` and `exports.require` point to it.
- Fix the types a CommonJS TypeScript project gets under `node16`/`nodenext`
  resolution. It resolved the ESM declarations and failed with TS1479 and
  TS1471. Each entry now also ships `.d.cts` declarations, and `exports` picks
  the declarations by `import` or `require`.
- The ESM (`.mjs`) and browser UMD (`.umd.js`) paths are unchanged, including
  the CDN URLs.
- The ESM and CommonJS bundles keep separate module state. Load the core and
  its subpaths (`lithent/helper`, `lithent/ssr`, ...) in the same format; do
  not mix `import` and `require` of lithent in one program.

This applies to `lithent`, `lithent/jsx-runtime`, `lithent/jsx-dev-runtime`,
`lithent/helper`, `lithent/devHelper`, `lithent/ssr`, `lithent/tag`,
`lithent/ftags` and `lithent/element`.

### lithent-concurrent 0.1.4

- Fix `require('lithent-concurrent')` and `require('lithent-concurrent/helper')`
  the same way: `.cjs` bundles for `main` and `exports.require`, and `.d.cts`
  declarations for CommonJS TypeScript projects.
- No runtime code changes. The ESM and UMD bundles are the same as in 0.1.3.
  Still works with `lithent ^1.22.1`.

## 2026-10-08

### lithent 1.24.0

A minor release because one documented behavior changes: removed DOM no longer
has its handlers detached one by one. No API is added or removed.

- **Changed:** handlers passed as props are left on DOM that is being removed
  and go away with it, both for nodes removed by a render and for `render()`'s
  destroy function. Unmount cleanups and DOM removal are unchanged. If you keep
  a reference to a removed node, its handlers can still be called, and an event
  that is already bubbling when the tree is destroyed reaches the handlers of
  removed ancestors. Handlers set on a portal target are still detached, since
  that element outlives the render.
- Cut the fixed cost of updates and removals. Removing a list of components no
  longer counts the parent's children once per component, internal diff fields
  are assigned instead of deleted, component props are synced in place, the
  redraw action is bound once per component, and newly added nodes skip the
  type comparison. Measurements are in `docs/benchmark/`.
- Component props are updated in place: only keys that are gone are deleted.
  A key that stays keeps its position, so `Object.keys(props)` no longer
  follows the parent's key order when the parent reorders the same keys.
- Fix the previous render's VDOM being kept alive through parent links. Keeping
  1,000 rows and updating part of them 100 times left 17.8 MB of JS heap after
  GC; it is now 4.0 MB.
- Fix a handler prop that is dropped from a node that stays: its listener was
  left attached.
- Fix a props object reused across renders being emptied. lithent no longer
  edits the previous props object.
- Fix `cacheUpdate` ignoring a change in the number of dependencies. A shorter
  or longer dependency array now invalidates the cache.
- Fix `renderToString` writing attribute values unescaped. `&`, `<`, `>` and
  `"` are escaped, including in `style`, and a prop whose name is not a valid
  attribute name is not written. A value that was escaped by hand before being
  passed is now escaped twice; pass the raw value.
- The UMD build mangles local names to stay inside the size budget; the ESM
  build is unchanged. Brotli 4,758 B (-34 B vs 1.23.0).

`lithent/helper` and `lithent/ssr` ship inside this package; the `cacheUpdate`
and `renderToString` fixes are not separate npm releases.

### lithent-concurrent 0.1.3

- **Changed:** the same handler policy as the base core. Removed DOM keeps its
  handlers until it is discarded; handlers on a portal target are detached.
- The same update and removal work as the base core, except the redraw binding,
  which stays per render to fit the scheduler.
- Fix the same VDOM retention through parent links, the same handler left on a
  node that stays, and the same emptied props object.
- Fix a low-priority build writing to a portal target before its commit. A new
  subtree that contains a portal now creates its DOM at commit, so an
  interrupted or retried build no longer adds content or handlers to the
  target.
- Brotli 6,385 B (+97 B vs 0.1.2). Still works with `lithent ^1.22.1`.

## 2026-10-06

### lithent 1.23.0

- Add the `lithent/element` subpath: `defineElement(name, component, options)`
  registers a `mount` or `lmount` component as a standard Custom Element, so it
  can be embedded in any page with a script and a tag. UMD global
  `lithentElement`; 998 B brotli on top of the core.
- Declared props (`String`, `Number`, `Boolean`, `Object`) are observed as
  kebab-case attributes with conversion and exposed as properties without it.
  Changes in one task render once; values assigned before the element is
  defined are kept.
- Renders into an open shadow root by default (`'closed'` or `false` for light
  DOM). `styles` are shared by every instance through one adopted style sheet,
  with a `<style>` fallback. Slots project the element's children.
- The component receives the element as `props.host`; `emit(host, name,
detail, init?)` dispatches a `CustomEvent` that bubbles, is composed and is
  cancelable unless `init` says otherwise.
- Moving an element keeps its state; removing it unmounts after a microtask.
  `defineElement` returns `undefined` without `customElements` (SSR).
- TypeScript infers the component's props from the declaration and rejects
  components that require or mistype them.
- Fix `render()`'s destroy function skipping unmount callbacks. It ran them
  only when the root component had re-rendered at least once, so a fresh
  component root, or components rendered under an element root, never saw the
  cleanup returned from `mountCallback`. It now runs unmount for the whole
  removed tree, once per component. Found while building `lithent/element`.
- Fix props on a custom element that was rendered before its definition. The
  property-or-attribute decision was cached per tag name, so after the upgrade
  lithent kept setting attributes: objects arrived as `"[object Object]"` and
  `false` as a present (true) attribute. The decision is now cached per
  prototype, so renders after the upgrade assign properties. Built-in elements
  and elements defined before rendering behave as before.
- Keep the real value of every prop on a custom element that is not upgraded
  yet, as an own property next to the attribute, for keys `HTMLElement` does
  not have (so `textContent` or `offsetWidth` never run a DOM setter). The
  element takes it over
  when it is defined, so a parent that renders the same values again after the
  upgrade no longer leaves an object as `"[object Object]"` or `false` as
  true.
- Unset a custom element property when the parent stops passing the prop.
  Removing a prop only removed the attribute, so a value passed as a property
  stayed on the element. lithent now assigns `undefined` through the upgraded
  element's own accessor, or deletes the kept value before the upgrade. Built-in elements behave as before.

These four fixes are the only changes to the base core; `lithent` grows by
53 B net (brotli 4,792 B).

`lithent/element` ships inside this package; its private workspace version is
0.1.0. It works with both cores and is covered by unit tests on both and by
browser tests in a plain page, next to a host app on another lithent copy, and
inside React 18.

### lithent-concurrent 0.1.2

- Fix the same `render()` destroy bug in the concurrent core: unmount callbacks
  now run for the whole removed tree.
- Fix the same stale property-or-attribute decision for custom elements
  rendered before their definition, and the same two boundaries: values are
  kept as own properties until the upgrade, and removed props unset the
  property.
- Brotli 6,288 B (+55 B vs 0.1.1). Still works with `lithent ^1.22.1`; use
  `lithent ^1.23.0` for `lithent/element`.

## 2026-10-02

### lithent-concurrent 0.1.1

- Rewrite the package README in English. No code changes.

### lithent 1.22.1

- Preserve dynamic JSX arrays as keyed lists in `jsx`, `jsxs` and `jsxDEV`.
  Adding, removing or reordering rows now preserves the state and DOM of
  existing keys, including after hydration.
- Fix a removed component being drawn back into the DOM. A redraw queued for a
  component earlier in the same tick (for example a `useContext` consumer or a
  `renew` call) ran after the component's removal and re-inserted its old row.
  Removed components are now marked retired so such redraws are skipped. This is
  the only change to the base core; `lithent` grows by 5 B (brotli 4,739 B).
- Notify a concurrent core when `store` or `lstore` writes occur. The base
  core keeps its existing store behavior and public API.
- Add browser regression coverage for both built cores, hydration, HMR,
  examples and docs, with five negative controls.

`lithent/helper` and `lithent/jsx-runtime` ship inside this package. Their private
workspace versions are 0.21.1; they are not separate npm releases.

### lithent-concurrent 0.1.0 — initial package

- Add `deferRender`, `whenIdle` and the low-level `hasPending` query.
- Ship `deferred`, `ldeferred` and `hasPendingRender` through
  `lithent-concurrent/helper`; its private workspace version is also 0.1.0.
- Interrupt and resume low-priority build work. DOM commits remain synchronous.
- Flush mount callbacks after the complete commit. Relative callback order,
  unmount cleanup order and final DOM remain compatible with the base core.
- Finish a parked low-priority build before an urgent render of a component
  inside it, and aim that render at the node the commit installed instead of
  dropping it (a consumer could keep the old context value).
- Fix a `deferRender` raised while an earlier low-priority build of the same
  component was in flight being dropped, which left the older value on screen
  with nothing pending. Found by the real-browser input measurement.
- Do not finish a parked low-priority build when an unrelated component (not an
  ancestor or descendant) renders urgently. Typing in an input next to a heavy
  list no longer runs the rest of that list's build inside each keystroke.
- Keep state writes immediate. Pending queries do not schedule renders;
  `nextTick` waits for synchronous work and `whenIdle` waits for deferred work.
- Do not provide Suspense, Promise-based render suspension or state snapshots
  per lane. Builds that mount components or run update callbacks are completed
  rather than discarded.

Requires `lithent ^1.22.1` for the shared JSX runtime and helpers. Alias only the
exact `lithent` core import; keep `lithent/*` subpaths unchanged. See
[`lithentConcurrent/README.md`](./lithentConcurrent/README.md).

### create-lithent 0.3.4

- Update the SPA and SSR templates to require `lithent ^1.22.1`.
  The generator downloads templates from the repository's default branch, so
  this version expects the updated templates to be merged there.
- Remove an unused interval cleanup and obsolete type-error suppressions so
  the generator passes the current TypeScript build.

### Documentation

- Add concurrent-rendering guidance to the AI agent skill (`skills/lithent`:
  new `reference/concurrent.md`, SKILL.md section, constraints) and the agent
  addon, and a section to `MANUAL.md`. Correct the `mountReadyCallback` note:
  it runs right after the WDom is created, before DOM insertion.

- Update the private `lithent-docs` site to 0.6.0, with English/Korean concurrent
  rendering and helper guides, a live demo and related API notes.
- Keep unchanged HMR, MDX, template and other private runtime package versions.
