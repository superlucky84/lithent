import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import type { Browser } from 'playwright-core';
import { bugs } from '../bugs.ts';
import type { Bug } from '../bugs.ts';
import { setups } from '../variants.ts';
import type { Setup } from '../variants.ts';
import { AgentFailure, BROWSER_PACKAGE, runAgent } from './agent.ts';
import { must, serve } from './processes.ts';
import {
  callsOf,
  isSameRun,
  readResults,
  summarize,
  writeResults,
} from './results.ts';
import type { Results } from './results.ts';
import {
  changesIn,
  judge,
  leaveReport,
  prepare,
  startFrom,
  warmUp,
} from './workspace.ts';
import type { Packages } from './workspace.ts';

// Gives every bug to an agent, once per set of tools and repeat, and judges
// what it leaves behind (docs/ax-demo/DESIGN.md DC-1, DC-2). Every run costs
// AI usage. Runs that are in the results already are not repeated.

const { values: options } = parseArgs({
  options: {
    model: { type: 'string' },
    repeats: { type: 'string', default: '5' },
    jobs: { type: 'string', default: '2' },
    bugs: { type: 'string', default: bugs.map(bug => bug.id).join(',') },
    setups: { type: 'string', default: setups.join(',') },
    budget: { type: 'string', default: '3' },
    minutes: { type: 'string', default: '15' },
    agent: { type: 'string', default: 'claude' },
    packages: { type: 'string', default: 'install' },
    out: {
      type: 'string',
      default: resolve(import.meta.dirname, '../results'),
    },
  },
});

const pick = <T>(
  all: readonly T[],
  names: string,
  nameOf: (item: T) => string
) =>
  names.split(',').map(name => {
    const item = all.find(candidate => nameOf(candidate) === name);
    if (!item)
      throw new Error(`"${name}" is none of ${all.map(nameOf).join(', ')}.`);
    return item;
  });

const amount = (name: 'repeats' | 'jobs' | 'budget' | 'minutes') => {
  const value = Number(options[name]);
  if (!(value > 0)) throw new Error(`--${name} has to be a number above 0.`);
  return value;
};

type Job = { bug: Bug; setup: Setup; repeat: number };

if (!options.model)
  throw new Error('--model is missing: the results depend on it.');
if (options.packages !== 'install' && options.packages !== 'link')
  throw new Error('--packages is either install or link.');
const model = options.model;
const packages: Packages = options.packages;
const chosenBugs = pick(bugs, options.bugs, bug => bug.id);
const chosenSetups = pick(setups, options.setups, setup => setup);
const repeats = amount('repeats');
const jobs = amount('jobs');
const budgetUsd = amount('budget');
const timeoutMs = amount('minutes') * 60_000;
const chrome = process.env.LITHENT_CHROME ?? chromium.executablePath();
const file = join(options.out, 'results.json');

const versionOf = async (dir: string, name: string): Promise<string> =>
  JSON.parse(
    await readFile(join(dir, 'node_modules', name, 'package.json'), 'utf8')
  ).version;

const main = async (work: string, browser: Browser) => {
  // From the runs of one repeat to the next, so that a slow hour hits all sets alike.
  const queue: Job[] = [];
  for (let repeat = 1; repeat <= repeats; repeat++)
    for (const bug of chosenBugs)
      for (const setup of chosenSetups) queue.push({ bug, setup, repeat });

  const prepared = (setup: Setup) => join(work, 'prepared', setup);
  await Promise.all(
    chosenSetups.map(setup => prepare(setup, prepared(setup), packages))
  );
  const reportOf = new Map<string, string>();
  for (const bug of chosenBugs.filter(candidate => candidate.leaveReport))
    for (const setup of chosenSetups) {
      const dir = join(work, 'reports', bug.id, setup);
      await startFrom(prepared(setup), dir);
      await leaveReport(bug, dir, browser);
      reportOf.set(
        `${bug.id} ${setup}`,
        await readFile(join(dir, 'reports/report-1.json'), 'utf8')
      );
    }

  const newest = prepared(chosenSetups.at(-1)!);
  const conditions: Results['conditions'] = {
    model,
    agent: (await must(options.agent, ['--version'], work)).trim(),
    browserTools: BROWSER_PACKAGE,
    packages,
    lithent: await versionOf(newest, 'lithent'),
    '@lithent/router': await versionOf(newest, '@lithent/router'),
    ...(chosenSetups.some(setup => setup !== 'screenshots') && {
      '@axtape/core': await versionOf(newest, '@axtape/core'),
    }),
    budgetUsd,
    minutes: timeoutMs / 60_000,
  };
  const results = (await readResults(file)) ?? { conditions, runs: [] };
  for (const [name, value] of Object.entries(conditions))
    if ((results.conditions[name] ??= value) !== value)
      throw new Error(
        `${file} was made with ${name} ${results.conditions[name]}, not ${value}. Move it away to begin anew.`
      );

  const runOne = async ({ bug, setup, repeat }: Job) => {
    const name = `${bug.id}-${setup}-${repeat}`;
    // The agent sees this path, so it has no name of a bug in it.
    const place = await mkdtemp(join(work, 'run-'));
    const dir = join(place, 'leaf-and-cup');
    await startFrom(prepared(setup), dir);
    const report = reportOf.get(`${bug.id} ${setup}`);
    if (report) {
      await mkdir(join(dir, 'reports'));
      await writeFile(join(dir, 'reports/report-1.json'), report);
    }
    const startedAt = new Date().toISOString();
    const site = await serve(dir, 'dev');
    try {
      await warmUp(site.origin, browser);
      const { transcript, ...run } = await runAgent(
        { bug, setup, dir, origin: site.origin },
        { command: options.agent, model, budgetUsd, timeoutMs, chrome }
      );
      await site.stop();
      const transcripts = join(options.out, 'transcripts');
      await mkdir(transcripts, { recursive: true });
      await writeFile(join(transcripts, `${name}.jsonl`), transcript);
      const changes = await changesIn(dir);
      const verdict = await judge(bug, setup, dir, browser);
      results.runs.push({
        ...{ bug: bug.id, setup, repeat, startedAt },
        ...{ ...verdict, ...run, changes },
      });
      results.runs.sort(
        (a, b) =>
          bugs.findIndex(({ id }) => id === a.bug) -
            bugs.findIndex(({ id }) => id === b.bug) ||
          setups.indexOf(a.setup) - setups.indexOf(b.setup) ||
          a.repeat - b.repeat
      );
      await writeResults(file, results);
      console.log(
        `${name}: ${verdict.fixed ? 'fixed' : 'not fixed'}, ${run.end}, ${callsOf(run)} tool calls, ${run.seconds} s, $${run.costUsd?.toFixed(2) ?? '?'}`
      );
    } finally {
      await site.stop();
      await rm(place, { recursive: true, force: true });
    }
  };

  const open = queue.filter(
    job =>
      !results.runs.some(run => isSameRun(run, { ...job, bug: job.bug.id }))
  );
  console.log(
    `${open.length} runs to go, ${queue.length - open.length} are done.`
  );
  let failure: unknown;
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      while (!failure && open.length > 0)
        await runOne(open.shift()!).catch(error => (failure ??= error));
    })
  );
  console.table(summarize(results));
  if (failure) throw failure;
};

const work = await realpath(await mkdtemp(join(tmpdir(), 'shop-')));
const browser = await chromium.launch({ executablePath: chrome });
try {
  await main(work, browser);
} catch (error) {
  if (!(error instanceof AgentFailure)) throw error;
  console.error(
    `The agent failed, so its run does not count: ${error.message}\nRun the same command again to go on.`
  );
  process.exitCode = 1;
} finally {
  await browser.close();
  await rm(work, { recursive: true, force: true });
}
