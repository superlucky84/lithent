import { constants, readdirSync } from 'node:fs';
import { cp, mkdir, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { chromium } from 'playwright-core';
import type { Page } from 'playwright-core';
import { viewport } from '../bugs.ts';
import type { Bug } from '../bugs.ts';
import { appDir, setupOf } from '../variants.ts';
import type { Setup } from '../variants.ts';
import { must, run, serve } from './processes.ts';
import { RunFailure } from './results.ts';

/** `install`: from npm, as a user gets the app. `link`: those of this repository. */
export type Packages = 'install' | 'link';

const LEFT_OUT = new Set(['node_modules', 'dist', 'reports']);

/** Every file that goes along from the app, or from a folder that replaces a part of it. */
export const filesOfApp = (folder: string): string[] =>
  readdirSync(folder, { withFileTypes: true })
    .filter(entry => !LEFT_OUT.has(entry.name))
    .flatMap(entry => {
      const path = join(folder, entry.name);
      return entry.isDirectory() ? filesOfApp(path) : [path];
    })
    .sort();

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
  else {
    await must('npm', ['install', '--no-audit', '--no-fund'], dir);
    // It describes bugs of this shop that axtape was improved for.
    await rm(join(dir, 'node_modules/@axtape/core/CHANGELOG.md'), {
      force: true,
    });
  }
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

/** Opens a page in a browser of its own, so that one that ends takes no other along. */
const visit = async <T>(chrome: string, act: (page: Page) => Promise<T>) => {
  const browser = await chromium.launch({
    executablePath: chrome,
    // The measurement cleans up more than the browser when it is stopped.
    handleSIGINT: false,
    handleSIGTERM: false,
    handleSIGHUP: false,
  });
  try {
    const page = await browser.newPage({ viewport });
    page.setDefaultTimeout(5000);
    return await act(page);
  } finally {
    await browser.close();
  }
};

const build = (dir: string) => run('npm', ['run', 'build'], dir);

/** Leaves the report of the customer in `reports/`, made with a production build. */
export const leaveReport = async (bug: Bug, dir: string, chrome: string) => {
  if (!bug.leaveReport) return;
  await must('npm', ['run', 'build'], dir);
  const site = await serve(dir, 'preview');
  try {
    await visit(chrome, page => bug.leaveReport!(page, site.origin));
  } finally {
    await site.stop();
    await rm(join(dir, 'dist'), { recursive: true });
  }
};

/** Loads the page once, so that Vite does not reload it under the agent. */
export const warmUp = (origin: string, chrome: string) =>
  visit(chrome, async page => {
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
  chrome: string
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
  for (let attempt = 1; attempt <= 3; attempt++) {
    const site = await serve(dir, 'preview');
    try {
      const { reason, isSound } = await visit(chrome, async page => {
        let hasCrashed = false;
        page.once('crash', () => (hasCrashed = true));
        const reason = await bug
          .check(page, site.origin)
          .catch((error: Error) => error.message);
        const isSound =
          !hasCrashed &&
          site.isRunning() &&
          page.context().browser()!.isConnected();
        return { reason, isSound };
      });
      // A browser or a server that ended says nothing about the bug.
      if (reason === null || isSound) return { fixed: reason === null, reason };
    } finally {
      await site.stop();
    }
  }
  throw new RunFailure(
    'The browser or the server ended three times during the check.'
  );
};
