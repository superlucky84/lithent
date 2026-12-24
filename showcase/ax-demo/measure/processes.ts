import { spawn } from 'node:child_process';
import type { ChildProcess, SpawnOptions } from 'node:child_process';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { setTimeout as sleep } from 'node:timers/promises';

export const freePort = () =>
  new Promise<number>((done, fail) => {
    const server = createServer();
    server.once('error', fail);
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address() as AddressInfo;
      server.close(() => done(port));
    });
  });

/** Every program that may still have a process. */
const started = new Set<ChildProcess>();
let isClosed = false;

/** Starts a program with a process group of its own, so `stop` ends its children too. */
export const start = (
  command: string,
  args: string[],
  options: SpawnOptions
): ChildProcess => {
  if (isClosed) throw new Error('The measurement was stopped.');
  const child = spawn(command, args, { ...options, detached: true });
  started.add(child);
  return child;
};

const isRunning = (child: ChildProcess) =>
  child.exitCode === null && child.signalCode === null;

/** Sends a signal to a program and its children. `false`: all of them are gone. */
const signal = ({ pid }: ChildProcess, name: NodeJS.Signals | 0) => {
  try {
    return process.kill(-pid!, name);
  } catch {
    return false;
  }
};

/** Ends a program and its children, also the ones it left behind. */
export const stop = async (child: ChildProcess) => {
  if (!child.pid || !started.has(child)) return;
  for (const name of ['SIGTERM', 'SIGKILL'] as const) {
    signal(child, name);
    for (let waited = 0; waited < 3000 && signal(child, 0); waited += 50)
      await sleep(50);
  }
  started.delete(child);
};

/** Ends every program. No other one can be started after this. */
export const stopAll = async () => {
  isClosed = true;
  await Promise.all([...started].map(stop));
};

/** Runs a program to its end. Resolves to its output, also when it fails. */
export const run = (command: string, args: string[], cwd: string) =>
  new Promise<{ ok: boolean; output: string }>((done, fail) => {
    const child = start(command, args, {
      cwd,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let output = '';
    child.stdout!.on('data', chunk => (output += chunk));
    child.stderr!.on('data', chunk => (output += chunk));
    child.once('error', fail);
    child.once('close', code => {
      void stop(child);
      // Above 128: a shell or npm says that a signal ended the program.
      if (code === null || code > 128)
        fail(new Error(`${command} ${args.join(' ')} was stopped.`));
      else done({ ok: code === 0, output });
    });
  });

/** Runs a program that has to succeed. */
export const must = async (command: string, args: string[], cwd: string) => {
  const { ok, output } = await run(command, args, cwd);
  if (!ok) throw new Error(`${command} ${args.join(' ')} failed:\n${output}`);
  return output;
};

export type Site = {
  origin: string;
  isRunning: () => boolean;
  stop: () => Promise<void>;
};

/** Serves a copy of the app with `npm run dev` or `npm run preview`. */
export const serve = async (
  dir: string,
  script: 'dev' | 'preview'
): Promise<Site> => {
  const port = await freePort();
  const child = start(
    'npm',
    [
      'run',
      script,
      '--',
      '--host',
      '127.0.0.1',
      '--port',
      `${port}`,
      '--strictPort',
    ],
    { cwd: dir, stdio: ['ignore', 'ignore', 'pipe'] }
  );
  let errors = '';
  child.stderr!.on('data', chunk => (errors += chunk));
  const origin = `http://127.0.0.1:${port}`;
  for (let waited = 0; waited < 30_000; waited += 100) {
    if (!isRunning(child)) break;
    const answers = await fetch(origin).then(
      response => response.ok,
      () => false
    );
    if (answers)
      return {
        origin,
        isRunning: () => isRunning(child),
        stop: () => stop(child),
      };
    await sleep(100);
  }
  await stop(child);
  throw new Error(`npm run ${script} did not start:\n${errors}`);
};
