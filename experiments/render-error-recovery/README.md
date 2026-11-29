# Component errors on the base core (2026-11)

Tools behind [docs/render-error-recovery](../../docs/render-error-recovery/REQUIREMENTS.md).
Run from the repository root after `pnpm build:core` (and `pnpm build:concurrent`).

## `variants.mjs`

Reproduces the four cases V1–V4 in Node with jsdom against a built core and
prints the DOM after each step and the errors that escaped:

```sh
node experiments/render-error-recovery/variants.mjs "$PWD/dist/lithent.mjs"
node experiments/render-error-recovery/variants.mjs "$PWD/lithentConcurrent/dist/lithentConcurrent.mjs"
```

## `core-renderErrorRecovery.test.tsx`

The regression test for V1–V4 moved to `src/tests/` with the fix (O1g,
2026-11-29). Before the fix, V2 and V4 fail on the base core; all four pass on
the concurrent core. The patches below are against the core before the fix:
apply them to a checkout of `e04f111` or earlier.

## `option-o1e.patch`

Option O1e of DESIGN §5 against the base core (`src/diff.ts`, `src/wDom.ts`,
`src/utils/redraw.ts`, `src/types/index.ts`):

```sh
git apply experiments/render-error-recovery/option-o1e.patch
git show e04f111:experiments/render-error-recovery/core-renderErrorRecovery.test.tsx > src/tests/core-renderErrorRecovery.test.tsx
pnpm build:core && pnpm size && pnpm test:dual
```

## `option-o1g.patch`

O1e with its two deferred operations queued as `bind` calls instead of arrow
functions (DESIGN §5.2). An arrow function that captures a parameter makes V8
allocate a context on every call of the enclosing function, even when the
branch never runs; `remakeNewWDom` runs for every redrawn node, and the
official runner's replace1k took one more scavenge per click (+2%). Same
behaviour as O1e, base +4B. Apply it the same way; this is the form to
implement.
