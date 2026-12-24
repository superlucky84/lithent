import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import type { Plugin } from 'vite';

export const appDir = resolve(import.meta.dirname, 'app');
const src = join(appDir, 'src');
const fixesDir = resolve(import.meta.dirname, 'fixes');

/** Path under `app/src` of every file that a fix replaces. */
export const fixedFiles = (bug: string) =>
  readdirSync(join(fixesDir, bug), { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry =>
      relative(join(fixesDir, bug), join(entry.parentPath, entry.name))
    );

/**
 * Serves the corrected copy of a file in place of the one in `app/src`. The
 * app itself says nothing about its bugs, because agents read it
 * (docs/ax-demo/DESIGN.md DC-2).
 */
export const applyFixes = (bugs: string[]): Plugin => {
  const replaced = new Map(
    bugs.flatMap(bug =>
      fixedFiles(bug).map(file => [join(src, file), join(fixesDir, bug, file)])
    )
  );
  for (const original of replaced.keys())
    if (!existsSync(original)) throw new Error(`Nothing to fix: ${original}`);

  return {
    name: 'ax-demo-fixes',
    enforce: 'pre',
    load(id) {
      const fixed = replaced.get(id.split('?')[0]!);
      return fixed ? readFileSync(fixed, 'utf8') : null;
    },
  };
};
