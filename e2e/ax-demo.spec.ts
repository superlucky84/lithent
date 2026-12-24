import { rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { build, preview } from 'vite';
import type { InlineConfig, PreviewServer } from 'vite';
import { bugs, viewport } from '../showcase/ax-demo/bugs';
import { appDir, applyFixes, fixedFiles } from '../showcase/ax-demo/fixes';
import { test, expect } from './test';

// showcase/ax-demo: a shop with four bugs (docs/ax-demo/). An agent gets the
// app as it is, so these tests prove that each bug is there and that only the
// corrected file of a bug removes it.

const repo = resolve(import.meta.dirname, '..');
let work: string;
let servers: Record<string, PreviewServer>;

const serve = async (
  name: string,
  fixes: string[],
  core: string
): Promise<PreviewServer> => {
  const config: InlineConfig = {
    root: appDir,
    configFile: resolve(appDir, 'vite.config.ts'),
    logLevel: 'error',
    plugins: [applyFixes(fixes)],
    resolve: { alias: [{ find: /^lithent$/, replacement: core }] },
    build: { outDir: resolve(work, name), emptyOutDir: true },
    preview: { host: '127.0.0.1', port: 0 },
  };
  await build(config);
  return preview(config);
};

const originOf = (name: string) =>
  servers[name].resolvedUrls!.local[0].replace(/\/$/, '');

test.use({ viewport });

test.beforeAll(async ({}, info) => {
  work = resolve(repo, `.e2e-work/ax-demo-${info.project.name}`);
  await rm(work, { recursive: true, force: true });
  process.env.REPORTS_DIR = resolve(work, 'reports');
  const core = resolve(
    repo,
    info.project.name === 'concurrent'
      ? 'lithentConcurrent/dist/lithentConcurrent.mjs'
      : 'dist/lithent.mjs'
  );
  const names = ['none', ...bugs.map(bug => bug.id)];
  servers = {};
  for (const name of names)
    servers[name] = await serve(name, name === 'none' ? [] : [name], core);
});

test.afterAll(async () => {
  for (const server of Object.values(servers ?? {})) await server.close();
  delete process.env.REPORTS_DIR;
});

test('ax demo: no file is corrected by two fixes', () => {
  const files = bugs.flatMap(bug => fixedFiles(bug.id));
  expect(files).toHaveLength(bugs.length);
  expect(new Set(files).size).toBe(files.length);
});

for (const bug of bugs) {
  test(`ax demo (${bug.id}): the bug is in the app`, async ({
    page,
    browserName,
  }) => {
    test.skip(
      bug.id === 'scroll' && browserName === 'webkit',
      'WebKit has no scroll anchoring: the late offer pushes the list back.'
    );
    expect(await bug.check(page, originOf('none'))).not.toBeNull();
  });

  test(`ax demo (${bug.id}): the corrected file removes it`, async ({
    page,
  }) => {
    expect(await bug.check(page, originOf(bug.id))).toBeNull();
  });
}
