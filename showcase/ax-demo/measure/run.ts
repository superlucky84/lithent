import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import {
  mkdir,
  mkdtemp,
  readFile,
  realpath,
  rm,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { bugs } from '../bugs.ts';
import type { Bug } from '../bugs.ts';
import { appDir, setupOf, setups } from '../variants.ts';
import type { Setup } from '../variants.ts';
import {
  argumentsFor,
  BROWSER_PACKAGE,
  runAgent,
  serversFor,
} from './agent.ts';
import type { AgentOptions, AgentRun } from './agent.ts';
import { must, serve, stopAll } from './processes.ts';
import {
  callsOf,
  isSameRun,
  readResults,
  RunFailure,
  summarize,
  writeResults,
} from './results.ts';
import type { Results } from './results.ts';
import {
  changesIn,
  filesOfApp,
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
    effort: { type: 'string', default: 'high' },
    repeats: { type: 'string', default: '5' },
    jobs: { type: 'string', default: '2' },
    bugs: { type: 'string', default: bugs.map(bug => bug.id).join(',') },
    setups: { type: 'string', default: setups.join(',') },
    budget: { type: 'string', default: '3' },
    minutes: { type: 'string', default: '15' },
    agent: { type: 'string', default: 'claude' },
    // Names of variables the agent needs besides the usual ones.
    env: { type: 'string', default: '' },
    packages: { type: 'string', default: 'install' },
    // results/<model> when it is not given.
    out: { type: 'string' },
  },
});

const pick = <T>(
  all: readonly T[],
  names: string,
  nameOf: (item: T) => string
) =>
  [...new Set(names.split(','))].map(name => {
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

const count = (name: 'repeats' | 'jobs') => {
  const value = amount(name);
  if (!Number.isInteger(value))
    throw new Error(`--${name} has to be a whole number.`);
  return value;
};

type Job = { bug: Bug; setup: Setup; repeat: number };

if (!options.model)
  throw new Error('--model is missing: the results depend on it.');
if (options.packages !== 'install' && options.packages !== 'link')
  throw new Error('--packages is either install or link.');
const packages: Packages = options.packages;
const chosenBugs = pick(bugs, options.bugs, bug => bug.id);
const chosenSetups = pick(setups, options.setups, setup => setup);
const repeats = count('repeats');
const jobs = count('jobs');
const agentOptions: AgentOptions = {
  command: options.agent,
  model: options.model,
  effort: options.effort,
  budgetUsd: amount('budget'),
  timeoutMs: amount('minutes') * 60_000,
  chrome: process.env.LITHENT_CHROME ?? chromium.executablePath(),
  environment: options.env.split(',').filter(Boolean),
};
const { chrome } = agentOptions;
const out =
  options.out ?? resolve(import.meta.dirname, '../results', options.model);
const file = join(out, 'results.json');

/** Changes with everything that an agent is given and with the checks. */
const hashOfTasks = async () => {
  const hash = createHash('sha256');
  const demo = resolve(import.meta.dirname, '..');
  hash.update(await readFile(join(demo, 'bugs.ts')));
  for (const folder of [appDir, setupOf('axtape'), setupOf('screenshots')])
    for (const path of filesOfApp(folder))
      hash.update(relative(demo, path)).update(await readFile(path));
  // The conditions name these on their own.
  const neutral = { ...agentOptions, model: '', effort: '', budgetUsd: 0 };
  for (const bug of bugs)
    for (const setup of setups) {
      const task = { bug, setup, dir: '/shop', origin: 'http://shop' };
      const given = [argumentsFor(task, neutral), serversFor(task, 'chrome')];
      hash.update(JSON.stringify(given));
    }
  return hash.digest('hex').slice(0, 12);
};

const main = async (work: string) => {
  const prepared = (setup: Setup) => join(work, 'prepared', setup);
  await Promise.all(
    chosenSetups.map(setup => prepare(setup, prepared(setup), packages))
  );
  // So that no agent has to wait for it, or goes without.
  if (packages === 'install')
    await must('npx', ['--yes', BROWSER_PACKAGE, '--version'], work);

  const versionOf = async (name: string) => {
    const versions = new Set<string>();
    for (const setup of chosenSetups) {
      const manifest = join(
        ...[prepared(setup), 'node_modules', name, 'package.json']
      );
      if (existsSync(manifest))
        versions.add(JSON.parse(await readFile(manifest, 'utf8')).version);
    }
    if (versions.size > 1)
      throw new Error(`The sets of tools have ${[...versions]} of ${name}.`);
    return [...versions].map(version => [name, version]);
  };
  const conditions: Results['conditions'] = {
    model: agentOptions.model,
    effort: agentOptions.effort,
    budgetUsd: agentOptions.budgetUsd,
    minutes: agentOptions.timeoutMs / 60_000,
    tasks: await hashOfTasks(),
    agent: (await must(options.agent, ['--version'], work)).trim(),
    browserTools: BROWSER_PACKAGE,
    chrome: (await must(chrome, ['--version'], work)).trim(),
    node: process.version,
    packages,
    ...Object.fromEntries([
      ...(await versionOf('lithent')),
      ...(await versionOf('@lithent/router')),
      ...(await versionOf('@lithent/lithent-vite')),
      ...(await versionOf('@axtape/core')),
      ...(await versionOf('vite')),
    ]),
  };
  const results: Results = (await readResults(file)) ?? {
    conditions,
    runs: [],
    discarded: [],
  };
  for (const [name, value] of Object.entries(conditions))
    if ((results.conditions[name] ??= value) !== value)
      throw new Error(
        `${file} was made with ${name} ${results.conditions[name]}, not ${value}. Move it away to begin anew.`
      );

  // From the runs of one repeat to the next, so that a slow hour hits all sets alike.
  const queue: Job[] = [];
  for (let repeat = 1; repeat <= repeats; repeat++)
    for (const bug of chosenBugs)
      for (const setup of chosenSetups) queue.push({ bug, setup, repeat });
  const open = queue.filter(
    job =>
      !results.runs.some(run => isSameRun(run, { ...job, bug: job.bug.id }))
  );
  console.log(
    `${open.length} runs to go, ${queue.length - open.length} are done.`
  );

  const reportOf = new Map<string, string>();
  for (const { bug, setup } of open) {
    const key = `${bug.id} ${setup}`;
    if (!bug.leaveReport || reportOf.has(key)) continue;
    const dir = join(work, 'reports', bug.id, setup);
    await startFrom(prepared(setup), dir);
    await leaveReport(bug, dir, chrome);
    reportOf.set(
      key,
      await readFile(join(dir, 'reports/report-1.json'), 'utf8')
    );
  }

  const keepTranscript = async (name: string, transcript: string) => {
    const transcripts = join(out, 'transcripts');
    await mkdir(transcripts, { recursive: true });
    await writeFile(join(transcripts, `${name}.jsonl`), transcript);
  };

  const runOne = async ({ bug, setup, repeat }: Job) => {
    const id = { bug: bug.id, setup, repeat };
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
    let run: AgentRun | undefined;
    try {
      await warmUp(site.origin, chrome);
      run = await runAgent(
        { bug, setup, dir, origin: site.origin },
        agentOptions
      );
      await site.stop();
      const { transcript, ...facts } = run;
      const [first] = results.runs;
      if (first && first.model !== run.model)
        throw new RunFailure(
          `The model was ${run.model}, and ${first.model} in the runs before.`
        );
      const changes = await changesIn(dir);
      const verdict = await judge(bug, setup, dir, chrome);
      await keepTranscript(name, transcript);
      results.runs.push({ ...id, startedAt, ...verdict, ...facts, changes });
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
    } catch (error) {
      if (!(error instanceof RunFailure)) throw error;
      const { seconds, costUsd, transcript } = { ...run, ...error.run };
      results.discarded.push({
        ...{ ...id, startedAt, reason: error.message },
        ...{ seconds: seconds ?? null, costUsd: costUsd ?? null },
      });
      await writeResults(file, results);
      await keepTranscript(
        `${name}-discarded-${results.discarded.length}`,
        transcript ?? ''
      );
      throw error;
    } finally {
      await site.stop();
      await rm(place, { recursive: true, force: true });
    }
  };

  let failure: unknown;
  await Promise.all(
    Array.from({ length: jobs }, async () => {
      while (!failure && open.length > 0)
        await runOne(open.shift()!).catch(error => (failure ??= error));
    })
  );
  if (results.runs.length > 0) console.table(summarize(results));
  if (failure) throw failure;
};

const work = await realpath(await mkdtemp(join(tmpdir(), 'shop-')));
// Agents have process groups of their own: Ctrl-C does not reach them, and
// they would go on at the cost of the user.
const stopped = new Promise<number>(done => {
  process.once('SIGHUP', () => done(129));
  process.once('SIGINT', () => done(130));
  process.once('SIGTERM', () => done(143));
});
const running = main(work);
let exitCode = 0;
try {
  exitCode = (await Promise.race([running, stopped])) ?? 0;
  if (exitCode > 0)
    console.error('Stopping the agents. The same command goes on from here.');
} catch (error) {
  if (!(error instanceof RunFailure)) throw error;
  console.error(
    `A run failed, so it does not count: ${error.message}\nRun the same command again to go on.`
  );
  exitCode = 1;
} finally {
  await stopAll();
  // The runs that this ended write down that they do not count.
  await Promise.race([running.catch(() => {}), sleep(5000)]);
  await rm(work, { recursive: true, force: true, maxRetries: 5 });
}
process.exit(exitCode);
