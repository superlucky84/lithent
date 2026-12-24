import { execFile } from 'node:child_process';
import { readFile, rm } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Results } from '../showcase/ax-demo/measure/results';
import { copyApp } from '../showcase/ax-demo/measure/workspace';
import { filesOf, setups } from '../showcase/ax-demo/variants';
import { test, expect } from './test';

// The measurement of docs/ax-demo/, from the copy of the app to the verdict,
// with a stand-in for the agent: this costs no AI usage. It has nothing to do
// with the core of the fixtures, so it runs once.

const demo = resolve(import.meta.dirname, '../showcase/ax-demo');
let work: string;

test.beforeEach(async ({ browserName }, info) => {
  test.skip(browserName !== 'chromium', 'The browser tools use Chromium.');
  test.setTimeout(120_000);
  work = resolve(
    demo,
    `../../.e2e-work/ax-demo-measure-${info.workerIndex}-${info.testId}`
  );
  await rm(work, { recursive: true, force: true });
});

test.afterEach(() => rm(work, { recursive: true, force: true }));

/** Runs the measurement with an agent that behaves as `FAKE_AGENT` says. */
const measure = (behavior: string, out: string, ...args: string[]) =>
  new Promise<{ code: number; output: string }>(done => {
    execFile(
      process.execPath,
      [
        ...['measure/run.ts', '--agent', join(demo, 'measure/fake-agent.ts')],
        ...['--model', 'none', '--packages', 'link', '--bugs', 'race'],
        ...['--repeats', '1', '--out', join(work, out), ...args],
      ],
      { cwd: demo, env: { ...process.env, FAKE_AGENT: behavior } },
      (error, stdout, stderr) =>
        done({ code: Number(error?.code ?? 0), output: stdout + stderr })
    );
  });

const runsIn = async (out: string) => {
  const file = join(work, out, 'results.json');
  return (JSON.parse(await readFile(file, 'utf8')) as Results).runs;
};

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
    expect(filesWith(/axtape/i).length > 0).toBe(setup !== 'screenshots');
    expect(filesWith(/router\/(axtape|recorder)/).length > 0).toBe(
      setup === 'lithent'
    );
  }
});

test('ax demo measure: a corrected app counts as fixed for every set of tools', async () => {
  const { code, output } = await measure('fix', 'fix', '--jobs', '3');
  expect(output).toContain('3 runs to go, 0 are done.');
  expect(code).toBe(0);
  const runs = await runsIn('fix');
  expect(runs.map(run => run.setup)).toEqual([...setups]);
  for (const run of runs) {
    expect(run).toMatchObject({
      ...{ bug: 'race', repeat: 1, fixed: true, reason: null, end: 'done' },
      ...{ tools: { Read: 2, Edit: 1 }, answer: 'Fixed race.' },
    });
    expect(run.changes).toContain('+++ b/src/data/catalog.ts');
  }
});

test('ax demo measure: an agent that did not correct the app counts as such', async () => {
  const one = ['--setups', 'axtape'];
  await Promise.all([
    measure('cheat', 'cheat', ...one),
    measure('break', 'break', ...one),
    measure('hang', 'hang', ...one, '--minutes', '0.05'),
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
});

test('ax demo measure: a run in which the agent failed is made again', async () => {
  const one = ['--setups', 'screenshots'];
  const failed = await measure('fail', 'again', ...one);
  expect(failed.output).toContain('Usage limit reached');
  expect(failed.code).toBe(1);
  await expect(runsIn('again')).rejects.toThrow('ENOENT');

  await measure('nothing', 'again', ...one);
  const done = await measure('fix', 'again', ...one);
  expect(done.output).toContain('0 runs to go, 1 are done.');
  expect(await runsIn('again')).toMatchObject([{ fixed: false }]);

  const other = await measure('fix', 'again', ...one, '--budget', '1');
  expect(other.output).toContain('was made with budgetUsd 3, not 1');
  expect(other.code).toBe(1);
});
