import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { Plugin } from 'vite';

export const appDir = resolve(import.meta.dirname, 'app');

/** Folder with the corrected copy of what is wrong for one bug. */
export const fixOf = (bug: string) =>
  resolve(import.meta.dirname, 'fixes', bug);

/** What an agent gets besides the source: every set has all of the one before. */
export const setups = ['screenshots', 'axtape', 'lithent'] as const;
export type Setup = (typeof setups)[number];

/** Folder with the files of the app that differ for one set of tools. */
export const setupOf = (setup: Exclude<Setup, 'lithent'>) =>
  resolve(import.meta.dirname, 'setups', setup);

/** Path in the app of every file that a folder replaces. */
export const filesOf = (folder: string) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => relative(folder, join(entry.parentPath, entry.name)));

/**
 * Serves the files of the folders in place of the ones in `app`. The app
 * itself says nothing about its bugs, because agents read it
 * (docs/ax-demo/DESIGN.md DC-2).
 */
export const replaceFiles = (...folders: string[]): Plugin => {
  const replaced = new Map(
    folders.flatMap(folder =>
      filesOf(folder).map(file => [join(appDir, file), join(folder, file)])
    )
  );
  for (const original of replaced.keys())
    if (!existsSync(original))
      throw new Error(`Nothing to replace: ${original}`);

  return {
    name: 'ax-demo-variant',
    enforce: 'pre',
    load(id) {
      const file = replaced.get(id.split('?')[0]!);
      return file ? readFileSync(file, 'utf8') : null;
    },
  };
};
