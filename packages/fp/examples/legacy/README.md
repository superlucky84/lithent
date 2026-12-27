# A legacy cart and an agent widget

From the workspace root, run `pnpm install --frozen-lockfile` and
`pnpm build:sequence`. Start the example with

```sh
cd packages/fp/examples/legacy
../../../../node_modules/.bin/vite --host 127.0.0.1
```

**Add one** writes to the host store. React and Vue subscribe through
`@stateref/connect-react` and `@stateref/connect-vue`. A Lithent Custom Element
uses the same store via `withStore`. Try **Call legacy add** and cancel the
dialog. Then approve it. **Propose one more** opens a state-ref draft diff.
Discard drops the proposal and Apply commits it to all three views.
The buttons call the same shared bridge used by WebMCP, so the example also
works in browsers without a model context.

## From an axtape recording to a reviewed adapter

1. Click a cart control and choose **Prepare prompt**. The local flight
   recorder captures clicks. Its fetch capture is disabled. Only the names
   and descriptions of recognized controls enter the prompt.
2. Give the prompt to a coding assistant. Paste its JSON selection into
   **Proposed action**, for example `{"name":"legacyAdd"}`, and choose
   **Preview adapter**. The example makes no model requests.
3. Review the generated module and the host method before installing it.
   Previewing text never executes it. The sample installs the checked-in
   `generated.mjs` and requires human confirmation for every agent call.

For an exported `axtape@1` recording, use Pick to pin the clicked control
if multiple actions are present. The CLI also accepts the minimal fixture.

```sh
node generate.mjs click.json
node generate.mjs click.json proposal.json
```

The prototype maps recorded clicks or taps to the capabilities in
`adapter.mjs`. A pin restricts the choice to that control. Unknown methods
and actions absent from the recording are rejected. Extend the mapping for
your application. Tape strings, selectors and model-generated code never
become executable source.

Run the browser checks with
`../../../../node_modules/.bin/playwright test --config playwright.config.mjs`.
Set `LITHENT_CHROME` to a local Chromium executable if needed.
