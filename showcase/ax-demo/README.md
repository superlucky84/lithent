# Hand over the bug, not a description of it

A small tea shop with four bugs, and a page that shows what an AI agent gets
when somebody presses **Send to Agent** in it. The page is published at
<https://superlucky84.github.io/lithent/ax-demo/>; the design notes are in
[docs/ax-demo](../../docs/ax-demo/).

| Path       | What it is                                                                                            |
| ---------- | ----------------------------------------------------------------------------------------------------- |
| `app/`     | The shop, with the bugs in it. It works on its own, and nothing in it says where the bugs are.        |
| `fixes/`   | The corrected file for each bug.                                                                      |
| `bugs.ts`  | What a customer says about each bug, and the check that it is gone.                                   |
| `handoff/` | Meets the bugs in a browser and hands them over. `recorded/` has the tapes and pictures that arrived. |
| `page/`    | Writes the page to `dist/` from `handoff/recorded/` and `results/`.                                   |
| `measure/` | Gives the bugs to a real AI with three sets of tools (`setups/`).                                     |
| `results/` | The committed measurements, one folder for each model.                                                |

## Try it

Take the shop out of a new clone, so that the agent does not find the fixes:

```sh
git clone --depth 1 https://github.com/superlucky84/lithent.git
cp -r lithent/showcase/ax-demo/app leaf-and-cup
cd leaf-and-cup
npm install
npx axtape connect claude --bridge-url http://127.0.0.1:5173   # or cursor, or codex --project
npm run dev -- --host 127.0.0.1
```

`connect antigravity` works too, but it changes the settings of all your
projects.

1. Open <http://127.0.0.1:5173> in a window at least 1,280 px wide. On a
   narrower one, the buttons of axtape cover the tabs of the shop.
2. Start your agent in the folder and tell it: "Wait for my tape with axtape,
   then find and fix the bug I send you."
3. Meet a bug and press **Send to Agent**:
   - Account: change the name and press "Shop". Nothing happens.
   - Cart: add a tea, wait until the message is gone and press "Place order".
     Nothing happens.
   - Shop: scroll down, open a tea and go back. The list has moved.

The fourth bug belongs to production. Run `npm run build` and `npm run preview`,
press "Tea" and right after it "Cups & pots", and press "Report a problem" once
the teas are there. The tape is now in `reports/`, and this plays it again:

```sh
npx axtape repro reports/report-1.json --url http://localhost:4173 --expect '#count=4 products'
```

It prints `REPRODUCED`. Fix the bug, run `npm run build` again, and it prints
`FIXED`.

## Change it

```sh
pnpm --filter lithent-ax-demo handoff   # meets the bugs again; half a minute
pnpm --filter lithent-ax-demo page      # rewrites the page
```

`e2e/ax-demo.spec.ts` checks in every pull request that each bug is there, that
its fix removes it, and that a new hand-off still points at the cause.
`pnpm --filter lithent-ax-demo measure --model <model>` runs a real AI and costs
money. A change to `app/`, `setups/`, `measure/` or `bugs.ts` parts the committed
results from the code they were made with.
