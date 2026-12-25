/**
 * Meets the four bugs in the shop, hands them over, and keeps what arrives in
 * `recorded/` for the page (docs/ax-demo/DESIGN.md DC-7).
 */
import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve } from 'node:path';
import { AxtapeMcpHandler } from '@axtape/core/mcp';
import { chromium } from 'playwright-core';
import type { Page } from 'playwright-core';
import { format } from 'prettier';
import { build, createServer, preview } from 'vite';
import type { InlineConfig } from 'vite';
import { bugs } from '../bugs.ts';
import { appDir, fixOf, replaceFiles } from '../variants.ts';
import { linesOf } from './lines.ts';
import { handOver, viewport } from './steps.ts';
import type { DevelopmentBug } from './steps.ts';

const out = resolve(import.meta.dirname, 'recorded');
const work = await mkdtemp(join(tmpdir(), 'ax-demo-handoff-'));
process.env.REPORTS_DIR = join(work, 'reports');

const host = '127.0.0.1';
const config = (port: number, folders: string[] = []): InlineConfig => ({
  root: appDir,
  configFile: resolve(appDir, 'vite.config.ts'),
  logLevel: 'error',
  plugins: [replaceFiles(...folders)],
  // The address is part of a tape, so it is always the same.
  server: { host, port, strictPort: true },
  preview: { host, port, strictPort: true },
});

const save = async (name: string, value: unknown) =>
  writeFile(
    join(out, name),
    await format(JSON.stringify(value), { parser: 'json' })
  );

/** The shop alone, without the buttons of axtape next to it. */
const photograph = (page: Page, name: string) =>
  page.screenshot({
    path: join(out, `${name}.png`),
    // A message that is still fading in would be hard to read.
    animations: 'disabled',
    clip: { x: 400, y: 0, width: 480, height: viewport.height },
  });

/** Replays the report of the customer with the command that an agent uses. */
const replay = (url: string) =>
  new Promise<unknown>((done, fail) =>
    execFile(
      process.execPath,
      [
        resolve(appDir, 'node_modules/@axtape/core/dist/cli/cli.js'),
        'repro',
        'reports/report-1.json',
        '--url',
        url,
        '--expect',
        '#count=4 products',
      ],
      { cwd: work },
      // The answer is in the output, also when it ends with an error.
      (_, output, problems) =>
        output ? done(JSON.parse(output)) : fail(new Error(problems))
    )
  );

const browser = await chromium.launch({
  executablePath: process.env.LITHENT_CHROME,
});
const openPage = () => browser.newPage({ viewport, deviceScaleFactor: 2 });

try {
  await rm(out, { recursive: true, force: true });
  await mkdir(out);

  const server = await createServer(config(5173));
  await server.listen();
  const origin = `http://${host}:5173`;
  const mcp = new AxtapeMcpHandler({ bridgeUrl: origin });
  for (const bug of ['blocker', 'overlay', 'scroll'] as DevelopmentBug[]) {
    const page = await openPage();
    const tape = await handOver(bug, page, origin, mcp);
    linesOf(bug, tape);
    await save(`${bug}.json`, tape);
    await photograph(page, bug);
    if (bug === 'blocker') {
      // It says "Sent!" for a moment.
      await page.getByRole('button', { name: 'Send to Agent' }).waitFor();
      await page
        .locator('axtape-pill .pill')
        .screenshot({ path: join(out, 'send.png') });
    }
    await page.close();
  }
  await server.close();
  // Set by the dev server. The build below would leave the recorder out.
  delete process.env.NODE_ENV;

  const race = bugs.find(({ id }) => id === 'race')!;
  const shops = { shop: [], corrected: [fixOf('race')] };
  const replays: Record<string, unknown> = {};
  for (const [name, folders] of Object.entries(shops)) {
    const options = {
      ...config(4173, folders),
      build: { outDir: join(work, name) },
    };
    await build(options);
    const served = await preview(options);
    const shop = `http://${host}:4173`;
    if (name === 'shop') {
      const page = await openPage();
      await race.leaveReport!(page, shop);
      await photograph(page, 'race');
      await page.close();
      const report = await readFile(
        join(work, 'reports/report-1.json'),
        'utf8'
      );
      await save('race.json', JSON.parse(report));
    }
    replays[name] = await replay(shop);
    await served.close();
  }
  await save('replays.json', replays);
  console.log(`Recorded in ${relative(process.cwd(), out)}.`);
} finally {
  await browser.close();
  await rm(work, { recursive: true, force: true });
}
