import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type { Bug } from '../bugs.ts';
import type { Setup } from '../variants.ts';
import type { AgentRun } from './agent.ts';

export type RunRecord = Omit<AgentRun, 'transcript'> & {
  bug: Bug['id'];
  setup: Setup;
  repeat: number;
  startedAt: string;
  fixed: boolean;
  /** What was still wrong. */
  reason: string | null;
  /** What the agent changed, as a diff. */
  changes: string;
};

export type Results = {
  /** Runs count together only when they were made under the same conditions. */
  conditions: Record<string, string | number>;
  runs: RunRecord[];
};

export const readResults = async (file: string): Promise<Results | null> => {
  try {
    return JSON.parse(await readFile(file, 'utf8'));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null;
    throw error;
  }
};

export const writeResults = async (file: string, results: Results) => {
  await mkdir(dirname(file), { recursive: true });
  await writeFile(`${file}.new`, `${JSON.stringify(results, null, 2)}\n`);
  await rename(`${file}.new`, file);
};

export const isSameRun = (
  a: Pick<RunRecord, 'bug' | 'setup' | 'repeat'>,
  b: Pick<RunRecord, 'bug' | 'setup' | 'repeat'>
) => a.bug === b.bug && a.setup === b.setup && a.repeat === b.repeat;

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length >> 1;
  return sorted.length % 2
    ? sorted[middle]!
    : (sorted[middle - 1]! + sorted[middle]!) / 2;
};

export const callsOf = ({ tools }: Pick<RunRecord, 'tools'>) =>
  Object.values(tools).reduce((sum, count) => sum + count, 0);

export type Summary = {
  bug: Bug['id'];
  setup: Setup;
  runs: number;
  fixed: number;
  /** Medians over all runs, the ones that failed included. */
  toolCalls: number;
  seconds: number;
};

export const summarize = ({ runs }: Results): Summary[] => {
  const groups = new Map<string, RunRecord[]>();
  for (const run of runs) {
    const key = `${run.bug} ${run.setup}`;
    groups.set(key, [...(groups.get(key) ?? []), run]);
  }
  return [...groups.values()].map(group => ({
    bug: group[0]!.bug,
    setup: group[0]!.setup,
    runs: group.length,
    fixed: group.filter(run => run.fixed).length,
    toolCalls: median(group.map(callsOf)),
    seconds: median(group.map(run => run.seconds)),
  }));
};
