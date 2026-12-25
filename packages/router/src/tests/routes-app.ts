// Writes small apps as real files, for the tests of `lithent-router routes`.
import { afterAll } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { resolveConfig } from 'vite';
import type { InlineConfig } from 'vite';
import lithentRouter, { describeRoutes } from '../vite';
import type { LithentRouterOptions, RoutesReport } from '../vite';

export const made: string[] = [];
afterAll(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

const PACKAGES = ['@lithent/router', 'lithent'];

export type Files = Record<string, string>;

/** Writes an app and gives the function that asks about it. */
export const app = (files: Files, config: InlineConfig = {}) => {
  const root = mkdtempSync(join(tmpdir(), 'lithent-routes-'));
  made.push(root);
  const write = (name: string, text: string) => {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
  };
  for (const name of PACKAGES) {
    const dir = `node_modules/${name}`;
    write(`${dir}/package.json`, JSON.stringify({ name, main: './index.js' }));
    write(`${dir}/index.js`, 'export {};');
    write(`${dir}/agent.js`, 'export {};');
    write(`${dir}/server.js`, 'export {};');
  }
  for (const [name, text] of Object.entries(files)) write(name, text);
  const ask = async (target?: string, cwd?: string): Promise<RoutesReport> =>
    describeRoutes({
      config: await resolveConfig(
        { root, configFile: false, logLevel: 'silent', ...config },
        'serve'
      ),
      target,
      cwd: cwd && join(root, cwd),
    });
  return Object.assign(ask, { root });
};

export const PAGE = 'export default () => null;';

/** An app with `routes.ts`. */
export const framework = (
  files: Files,
  options?: LithentRouterOptions,
  config: InlineConfig = {}
) =>
  app(
    { 'src/root.tsx': PAGE, ...files },
    { ...config, plugins: [lithentRouter(options)] }
  );
