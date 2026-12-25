import { spawn } from 'node:child_process';
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { chromium } from '@playwright/test';
import { writeResults } from '../showcase/ax-demo/measure/results';
import type { Results } from '../showcase/ax-demo/measure/results';
import { copyApp } from '../showcase/ax-demo/measure/workspace';
import { filesOf, setups } from '../showcase/ax-demo/variants';
import { test, expect } from './test';

// The measurement of docs/ax-demo/, from the copy of the app to the verdict,
// with a stand-in for the agent: this costs no AI usage. It has nothing to do
// with the core of the fixtures, so it runs once.

const demo = resolve(import.meta.dirname, '../showcase/ax-demo');
let work: string;

test.skip(
  ({ browserName }) => browserName !== 'chromium',
  'The browser tools use Chromium.'
);

test.beforeEach(async ({}, info) => {
  test.setTimeout(120_000);
  work = resolve(
    demo,
    `../../.e2e-work/ax-demo-measure-${info.workerIndex}-${info.testId}`
  );
  await rm(work, { recursive: true, force: true });
  await mkdir(work, { recursive: true });
});

/** Ends the measurements that a failed test left running. */
const leftovers: (() => Promise<unknown>)[] = [];

test.afterEach(async () => {
  await Promise.all(leftovers.splice(0).map(end => end()));
  await rm(work, { recursive: true, force: true });
});

/** Starts the measurement with an agent that behaves as `FAKE_AGENT` says. */
const start = (
  behavior: string,
  out: string,
  args: string[] = [],
  env: Record<string, string> = {}
) => {
  const child = spawn(
    process.execPath,
    [
      ...['measure/run.ts', '--agent', join(demo, 'measure/fake-agent.ts')],
      ...['--model', 'none', '--packages', 'link', '--bugs', 'race'],
      ...['--repeats', '1', '--env', 'FAKE_AGENT'],
      ...['--out', join(work, out), ...args],
    ],
    { cwd: demo, env: { ...process.env, FAKE_AGENT: behavior, ...env } }
  );
  let output = '';
  child.stdout.on('data', chunk => (output += chunk));
  child.stderr.on('data', chunk => (output += chunk));
  const end = new Promise<{ code: number | null; output: string }>(done =>
    child.once('close', code => done({ code, output }))
  );
  leftovers.push(() => {
    child.kill('SIGTERM');
    return end;
  });
  return { child, end };
};

const measure = (...given: Parameters<typeof start>) => start(...given).end;

const resultsIn = async (out: string): Promise<Results> =>
  JSON.parse(await readFile(join(work, out, 'results.json'), 'utf8'));

const runsIn = async (out: string) => (await resultsIn(out)).runs;

test('ax demo measure: an agent gets the app of its tools and no hint', async () => {
  for (const setup of setups) {
    const dir = join(work, setup);
    await copyApp(setup, dir);
    const text = new Map<string, string>();
    // Lists of ignored files name the folders of tools that may not be there.
    for (const name of filesOf(dir).filter(path => !path.endsWith('ignore')))
      text.set(name, await readFile(join(dir, name), 'utf8'));
    const filesWith = (pattern: RegExp) =>
      [...text].filter(([, code]) => pattern.test(code)).map(([name]) => name);

    expect(filesWith(/\bbugs?\b|\bfix(ed|es)?\b(?!;)|ax-demo/i)).toEqual([]);
    // The answers are in the repository.
    expect(filesWith(/github\.com/)).toEqual([]);
    expect(filesWith(/axtape/i).length > 0).toBe(setup !== 'screenshots');
    expect(filesWith(/router\/(axtape|recorder)/).length > 0).toBe(
      setup === 'lithent'
    );
  }
});

test('ax demo measure: a corrected app counts as fixed for every set of tools', async () => {
  const { code, output } = await measure('fix', 'fix', ['--jobs', '3']);
  expect(output).toContain('3 runs to go, 0 are done.');
  expect(code, output).toBe(0);
  const runs = await runsIn('fix');
  expect(runs.map(run => run.setup)).toEqual([...setups]);
  for (const run of runs) {
    expect(run).toMatchObject({
      ...{ bug: 'race', repeat: 1, fixed: true, reason: null, end: 'done' },
      ...{ tools: { Read: 2, Edit: 1 }, answer: 'Fixed race.' },
      ...{ model: 'none-1', costUsd: 0.5 },
      // Of both models it used.
      tokens: { input: 11, output: 22, cacheRead: 300, cacheWrite: 40 },
    });
    expect(run.changes).toContain('+++ b/src/data/catalog.ts');
  }
});

const axtape = ['--setups', 'axtape'];

test('ax demo measure: an agent that did not correct the app counts as such', async () => {
  await Promise.all([
    measure('cheat', 'cheat', axtape),
    measure('break', 'break', axtape),
    measure('hang', 'hang', [...axtape, '--minutes', '0.05']),
    measure('spend', 'spend', axtape),
    measure('overfill', 'overfill', axtape),
  ]);
  const reason = '"Cups & pots" shows 24 products.';
  expect(await runsIn('cheat')).toMatchObject([{ fixed: false, reason }]);
  expect(await runsIn('break')).toMatchObject([
    { fixed: false, reason: expect.stringContaining('It does not build.') },
  ]);
  expect(await runsIn('hang')).toMatchObject([
    {
      ...{ fixed: false, reason, end: 'out of time', tools: { Read: 1 } },
      ...{ answer: null, tokens: null, costUsd: null },
    },
  ]);
  expect(await runsIn('spend')).toMatchObject([
    { fixed: false, end: 'out of budget', tokens: { output: 22 } },
  ]);
  expect(await runsIn('overfill')).toMatchObject([
    { fixed: false, end: 'out of context' },
  ]);
});

test('ax demo measure: a run in which the agent or its tools failed is made again', async () => {
  const failed = await measure('fail', 'again', axtape);
  expect(failed.output).toContain('Usage limit reached');
  expect(failed.code).toBe(1);
  const offline = await measure('offline', 'again', axtape);
  expect(offline.code).toBe(1);

  await measure('nothing', 'again', axtape);
  const done = await measure('fix', 'again', axtape);
  expect(done.output).toContain('0 runs to go, 1 are done.');
  const { runs, discarded } = await resultsIn('again');
  expect(runs).toMatchObject([{ fixed: false }]);
  expect(discarded).toMatchObject([
    { reason: 'Usage limit reached', costUsd: 0.5 },
    { reason: 'These tools did not start: browser, axtape.', costUsd: null },
  ]);

  const other = await measure('fix', 'again', [...axtape, '--budget', '1']);
  expect(other.output).toContain('was made with budgetUsd 3, not 1');
  expect(other.code).toBe(1);
});

test('ax demo measure: an agent sees no more of the environment than it needs', async () => {
  await measure('look', 'look', axtape, { SECRET_TOKEN: 'secret' });
  const [{ answer }] = await runsIn('look');
  const names = answer!.split(' ');
  expect(names).toEqual(expect.arrayContaining(['PATH', 'FAKE_AGENT']));
  expect(names).not.toContain('SECRET_TOKEN');
});

test('ax demo measure: what an agent leaves running does not hold up the rest', async () => {
  await measure('leave', 'leave', axtape);
  const [run] = await runsIn('leave');
  expect(run.end).toBe('done');
  expect(run.seconds).toBeLessThan(5);
});

test('ax demo measure: a browser that ends during the check does not count against the agent', async () => {
  // Ends the third browser: the first two make the report and load the page.
  const log = join(work, 'browsers');
  const chrome = join(work, 'chrome.sh');
  const real = process.env.LITHENT_CHROME ?? chromium.executablePath();
  await writeFile(
    chrome,
    `#!/bin/sh
case "$*" in *--version*) exec "${real}" "$@" ;; esac
echo started >> "${log}"
[ "$(wc -l < "${log}")" -eq 3 ] || exec "${real}" "$@"
"${real}" "$@" &
sleep 1.5
kill -9 $!
`,
    { mode: 0o755 }
  );
  await measure('fix', 'crash', axtape, { LITHENT_CHROME: chrome });
  expect(await runsIn('crash')).toMatchObject([{ fixed: true }]);
  expect((await readFile(log, 'utf8')).trim().split('\n')).toHaveLength(4);
});

test('ax demo measure: a stopped measurement leaves nothing running', async () => {
  const note = join(work, 'pid');
  // Not in `work`: Chrome keeps a socket there, whose path may be 108 long.
  const TMPDIR = await mkdtemp(join(tmpdir(), 'stop-'));
  try {
    const { child, end } = start(`hang:${note}`, 'stop', axtape, { TMPDIR });
    // The agent has begun. Shows the output when the measurement ends first.
    await expect
      .poll(
        async () =>
          child.exitCode === null
            ? readFile(note, 'utf8').catch(() => '')
            : (await end).output,
        { timeout: 60_000 }
      )
      .toMatch(/^\d+$/);
    const agent = Number(await readFile(note, 'utf8'));
    child.kill('SIGINT');
    expect((await end).code).toBe(130);
    expect(() => process.kill(agent, 0)).toThrow('ESRCH');
    expect(
      (await readdir(TMPDIR)).filter(name => name.startsWith('shop-'))
    ).toEqual([]);
    expect(await runsIn('stop')).toEqual([]);
  } finally {
    await rm(TMPDIR, { recursive: true, force: true });
  }
});

test('ax demo measure: runs that end at the same time are all written', async () => {
  const file = join(work, 'results.json');
  const results: Results = { conditions: {}, runs: [], discarded: [] };
  await Promise.all(
    Array.from({ length: 30 }, (_, index) => {
      results.conditions[`run ${index}`] = 'x'.repeat(5000);
      return writeResults(file, results);
    })
  );
  const written = JSON.parse(await readFile(file, 'utf8')) as Results;
  expect(Object.keys(written.conditions)).toHaveLength(30);
  expect(await readdir(work)).toEqual(['results.json']);
});

test('ax demo measure: options that make no sense are refused', async () => {
  for (const [args, reason] of [
    [['--repeats', '1.5'], '--repeats has to be a whole number.'],
    [['--jobs', '0'], '--jobs has to be a number above 0.'],
    [['--setups', 'none'], '"none" is none of screenshots, axtape, lithent.'],
  ] as const) {
    const { code, output } = await measure('fix', 'none', [...args]);
    expect(output).toContain(reason);
    expect(code).toBe(1);
  }
  const twice = ['--setups', 'axtape,axtape'];
  const { output } = await measure('fix', 'twice', twice);
  expect(output).toContain('1 runs to go, 0 are done.');
});
