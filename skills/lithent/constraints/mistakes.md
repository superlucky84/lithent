---
title: Common Mistakes
category: constraints
version: {{VERSION}}
---

# Common Mistakes

- Reading `c.props.foo` instead of calling `c.props().foo` inside `@lithent/fp` setup steps.
- Passing a callback to `withState('items', c => ...)` instead of a direct value `withState('items', init.props().items)`.
- Passing a `.scoped.css` class onto a custom component (`<Stack class="card">`) instead of an intrinsic HTML element (`<article class="card"><Stack>...</Stack></article>`).
- Hardcoding hex/rgb colors in `*.scoped.css` when `src/tokens.css` exists, or writing unanchored bare `:global(.foo)`.
- Calling `getSharedAgentBridge()` during SSR or omitting `writes` in `defineAction` on a draft-backed store.
- Destructuring props in the mounter and expecting primitive values to update.
- Using `props.children` instead of the `children` argument.
- Swapping argument order for `mount` or `lmount`.
- Calling `state`/`lstate` outside the mounter (e.g., in updaters/handlers).
- Using `state` with `lmount` or `lstate` with `mount`.
- Creating `store`/`lstore` inside components (new store per render).
- Mutating arrays or nested objects directly instead of replacing references.
- Calling `deferRender` for state that lives in the same component as the urgent input (the sync render absorbs it).
- Using a prefix alias for `lithent-concurrent`, which also rewrites `lithent/helper` and `lithent/jsx-runtime`.
- Treating `updateCallback`'s returned function as an unmount cleanup.
