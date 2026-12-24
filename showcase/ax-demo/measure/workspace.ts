import { constants } from 'node:fs';
import { cp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import type { Browser } from 'playwright-core';
import { viewport } from '../bugs.ts';
import type { Bug } from '../bugs.ts';
import { appDir, setupOf } from '../variants.ts';
import type { Setup } from '../variants.ts';
import { must, run, serve } from './processes.ts';

/** `install`: from npm, as a user gets the app. `link`: those of this repository. */
export type Packages = 'install' | 'link';

const LEFT_OUT = new Set(['node_modules', 'dist', 'reports']);

/**
 * Copies the app for one set of tools. Nothing of this folder besides the app
 * goes along: no corrected file, no test, no document, no history.
 */
export const copyApp = async (setup: Setup, dir: string) => {
  await mkdir(dir, { recursive: true });
  await cp(appDir, dir, {
    recursive: true,
    filter: source => source === appDir || !LEFT_OUT.has(basename(source)),
  });
  if (setup === 'lithent') return;
  await cp(setupOf(setup), dir, { recursive: true });
  await rm(join(dir, 'src/devtools.ts'));
  if (setup === 'axtape') return;
  const file = join(dir, 'package.json');
  const manifest = JSON.parse(await readFile(file, 'utf8'));
  delete manifest.dependencies['@axtape/core'];
  delete manifest.devDependencies['playwright-core'];
  await writeFile(file, `${JSON.stringify(manifest, null, 2)}\n`);
};

/** Makes the copy that every run with these tools starts from. */
export const prepare = async (
  setup: Setup,
  dir: string,
  packages: Packages
) => {
  await copyApp(setup, dir);
  if (packages === 'link')
    await symlink(join(appDir, 'node_modules'), join(dir, 'node_modules'));
  else await must('npm', ['install', '--no-audit', '--no-fund'], dir);
};

const git = (dir: string, ...args: string[]) =>
  must(
    'git',
    [
      ...['-c', 'user.name=shop', '-c', 'user.email=shop@example.com'],
      ...['-c', 'commit.gpgSign=false', ...args],
    ],
    dir
  );

/** A fresh copy for one run. */
export const startFrom = async (prepared: string, dir: string) => {
  await mkdir(dir, { recursive: true });
  await cp(prepared, dir, {
    recursive: true,
    verbatimSymlinks: true,
    mode: constants.COPYFILE_FICLONE,
  });
  await git(dir, 'init', '--quiet');
  await git(dir, 'add', '--all');
  await git(dir, 'commit', '--quiet', '--message', 'Leaf & Cup');
};

/** What an agent changed, new files included. */
export const changesIn = async (dir: string) => {
  await git(dir, 'add', '--all');
  return git(dir, 'diff', '--cached');
};

const visit = async <T>(
  browser: Browser,
  act: (page: import('playwright-core').Page) => Promise<T>
) => {
  const page = await browser.newPage({ viewport });
  page.setDefaultTimeout(5000);
  try {
    return await act(page);
  } finally {
    await page.close();
  }
};

const build = (dir: string) => run('npm', ['run', 'build'], dir);

/** Leaves the report of the customer in `reports/`, made with a production build. */
export const leaveReport = async (bug: Bug, dir: string, browser: Browser) => {
  if (!bug.leaveReport) return;
  await must('npm', ['run', 'build'], dir);
  const site = await serve(dir, 'preview');
  try {
    await visit(browser, page => bug.leaveReport!(page, site.origin));
  } finally {
    await site.stop();
    await rm(join(dir, 'dist'), { recursive: true });
  }
};

/** Loads the page once, so that Vite does not reload it under the agent. */
export const warmUp = (origin: string, browser: Browser) =>
  visit(browser, async page => {
    await page.goto(origin);
    await page.waitForSelector('.promo');
    await page.waitForTimeout(500);
  });

export type Verdict = { fixed: boolean; reason: string | null };

/**
 * Whether the bug is gone for a customer: in a production build of what the
 * agent left in `src/`, with the server and the settings of the shop.
 */
export const judge = async (
  bug: Bug,
  setup: Setup,
  dir: string,
  browser: Browser
): Promise<Verdict> => {
  const original = `${dir}-original`;
  await copyApp(setup, original);
  for (const name of [
    'server',
    'index.html',
    'package.json',
    'tsconfig.json',
    'vite.config.ts',
  ]) {
    await rm(join(dir, name), { recursive: true, force: true });
    await cp(join(original, name), join(dir, name), { recursive: true });
  }
  await rm(original, { recursive: true });

  const built = await build(dir);
  if (!built.ok)
    return { fixed: false, reason: `It does not build.\n${built.output}` };
  const site = await serve(dir, 'preview');
  try {
    const reason = await visit(browser, page =>
      bug.check(page, site.origin).catch((error: Error) => error.message)
    );
    return { fixed: reason === null, reason };
  } finally {
    await site.stop();
  }
};
