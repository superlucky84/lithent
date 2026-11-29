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

The regression test for V1–V4. It goes to `src/tests/` together with the fix:
without it, V2 and V4 fail on the base core and all four pass on the concurrent
core (this directory is outside both runners, so the copy here is not run).

## `option-o1e.patch`

Option O1e of DESIGN §5 against the base core (`src/diff.ts`, `src/wDom.ts`,
`src/utils/redraw.ts`, `src/types/index.ts`):

```sh
git apply experiments/render-error-recovery/option-o1e.patch
cp experiments/render-error-recovery/core-renderErrorRecovery.test.tsx src/tests/
pnpm build:core && pnpm size && pnpm test:dual
```
