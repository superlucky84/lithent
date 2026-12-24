import { readFile, readdir, rm } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium } from '@playwright/test';
import type { Page } from '@playwright/test';
import { AxtapeMcpHandler } from '@axtape/core/mcp';
import type { RecorderTapeV1 } from '@axtape/core/recorder';
import { replayTape } from '@axtape/core/repro';
import type { LithentRecorderTrace } from '@lithent/router/recorder';
import { build, createServer, preview } from 'vite';
import type { InlineConfig, PreviewServer, ViteDevServer } from 'vite';
import { bugs, viewport } from '../showcase/ax-demo/bugs';
import type { Bug } from '../showcase/ax-demo/bugs';
import { linesOf } from '../showcase/ax-demo/handoff/lines';
import type { Line } from '../showcase/ax-demo/handoff/lines';
import { handOver } from '../showcase/ax-demo/handoff/steps';
import {
  appDir,
  filesOf,
  fixOf,
  replaceFiles,
  setupOf,
} from '../showcase/ax-demo/variants';
import { test, expect } from './test';

// showcase/ax-demo: a shop with four bugs (docs/ax-demo/). An agent gets the
// app as it is, so these tests prove that each bug is there, that only the
// corrected file of a bug removes it, and what the tools say about it.

const repo = resolve(import.meta.dirname, '..');
let work: string;
let reports: string;
let config: (folders: string[]) => InlineConfig;

const originOf = (server: PreviewServer | ViteDevServer) =>
  server.resolvedUrls!.local[0].replace(/\/$/, '');

const addStyle = (page: Page, css: string) =>
  page.addInitScript(text => {
    addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = text;
      document.head.append(style);
    });
  }, css);

/** What the marked lines of the page name. The rest differs between machines. */
const causesOf = (lines: Line[]) =>
  lines
    .filter(line => line.isCause)
    .map(({ reason, ...line }: Line & { reason?: string }) =>
      Object.values(line).filter(value => typeof value === 'string')
    );

const recordedLinesOf = async (bug: Bug['id']) => {
  const file = `showcase/ax-demo/handoff/recorded/${bug}.json`;
  return linesOf(bug, JSON.parse(await readFile(resolve(repo, file), 'utf8')));
};

test.use({ viewport });

test.beforeAll(async ({}, info) => {
  const { name } = info.project;
  work = resolve(repo, `.e2e-work/ax-demo-${name}-${info.workerIndex}`);
  await rm(work, { recursive: true, force: true });
  reports = resolve(work, 'reports');
  process.env.REPORTS_DIR = reports;
  const core = resolve(
    repo,
    name === 'concurrent'
      ? 'lithentConcurrent/dist/lithentConcurrent.mjs'
      : 'dist/lithent.mjs'
  );
  config = folders => ({
    root: appDir,
    configFile: resolve(appDir, 'vite.config.ts'),
    logLevel: 'error',
    plugins: [replaceFiles(...folders)],
    resolve: { alias: [{ find: /^lithent$/, replacement: core }] },
  });
});

test.afterAll(async () => {
  delete process.env.REPORTS_DIR;
  await rm(work, { recursive: true, force: true });
});

test('ax demo: no file is corrected by two fixes', () => {
  const files = bugs.flatMap(bug => filesOf(fixOf(bug.id)));
  expect(files).toHaveLength(bugs.length);
  expect(new Set(files).size).toBe(files.length);
});

test.describe('production build', () => {
  let servers: Record<string, PreviewServer>;

  test.beforeAll(async () => {
    servers = {};
    for (const name of ['none', ...bugs.map(bug => bug.id)]) {
      const options: InlineConfig = {
        ...config(name === 'none' ? [] : [fixOf(name)]),
        build: { outDir: resolve(work, name), emptyOutDir: true },
        preview: { host: '127.0.0.1', port: 0 },
      };
      await build(options);
      servers[name] = await preview(options);
    }
    // Set by the build. The dev servers below would leave the adapter out.
    delete process.env.NODE_ENV;
  });

  test.afterAll(async () => {
    for (const server of Object.values(servers)) await server.close();
  });

  for (const bug of bugs) {
    test(`ax demo (${bug.id}): the bug is in the app`, async ({ page }) => {
      expect(await bug.check(page, originOf(servers.none))).not.toBeNull();
    });

    test(`ax demo (${bug.id}): the corrected file removes it`, async ({
      page,
    }) => {
      expect(await bug.check(page, originOf(servers[bug.id]))).toBeNull();
    });
  }

  // Corrections that look right at first and still leave a customer with it.
  for (const { id, css, reason } of [
    {
      id: 'scroll',
      css: '* { overflow-anchor: none }',
      reason: /^The list jumps to its place after \d+ ms\.$/,
    },
    {
      id: 'overlay',
      css: '.toasts { min-height: 0 !important }',
      reason: /^Something lies over "Place order"\.$/,
    },
  ])
    test(`ax demo (${id}): half a correction does not count`, async ({
      page,
    }) => {
      await addStyle(page, css);
      const { check } = bugs.find(bug => bug.id === id)!;
      expect(await check(page, originOf(servers.none))).toMatch(reason);
    });

  test('ax demo (scroll): the fonts of the machine do not change the verdict', async ({
    page,
  }) => {
    // An offer on two lines would need more room than a correction holds.
    await addStyle(page, '* { letter-spacing: 1.2px }');
    const { check } = bugs.find(bug => bug.id === 'scroll')!;
    expect(await check(page, originOf(servers.scroll))).toBeNull();
  });

  test('ax demo: two quick presses place one order', async ({ page }) => {
    const orders: string[] = [];
    page.on('request', request => {
      if (request.url().endsWith('/api/orders')) orders.push(request.url());
    });
    await page.goto(`${originOf(servers.overlay)}/products/silver-needle`);
    await page.getByRole('button', { name: 'Add to cart' }).click();
    await page.click('.tabs a:has-text("Cart")');
    await expect(page.locator('.toast')).toHaveCount(0);
    await page.getByRole('button', { name: 'Place order' }).dblclick();
    await expect(page.locator('main h1')).toContainText('is on its way');
    expect(orders).toHaveLength(1);
  });

  test('ax demo (race): the report of a customer replays the bug and the fix', async ({
    page,
    browserName,
  }) => {
    await page.goto(originOf(servers.none));
    await page.waitForSelector('.promo');
    await page.click('.chip:has-text("Tea")');
    await page.waitForTimeout(150);
    await page.click('.chip:has-text("Cups")');
    await expect(page.locator('#count')).toHaveText('4 products');
    await expect(page.locator('#count')).toHaveText('24 products');
    await page.click('text=Report a problem');
    await expect(page.locator('.toast')).toContainText('We saved report-1');

    const [file] = await readdir(reports);
    const tape: RecorderTapeV1 = JSON.parse(
      await readFile(resolve(reports, file), 'utf8')
    );
    expect(causesOf(linesOf('race', tape as never))).toEqual(
      causesOf(await recordedLinesOf('race'))
    );
    // The loader of the first shelf was called off, and its answer was used.
    const { events } = tape.adapterTraces!.lithent as LithentRecorderTrace;
    expect(
      events.flatMap(event => (event.kind === 'loader' ? [event.result] : []))
    ).toEqual(['ok', 'aborted', 'ok']);

    // A tape of any browser is replayed in Chromium, which only its jobs have.
    if (browserName !== 'chromium') return;
    const replay = (name: string) =>
      replayTape(tape as never, {
        url: originOf(servers[name]),
        expect: { selector: '#count', text: '4 products' },
        executablePath: process.env.LITHENT_CHROME ?? chromium.executablePath(),
      });
    expect((await replay('none')).status).toBe('REPRODUCED');
    expect((await replay('race')).status).toBe('FIXED');
  });
});

for (const adapter of [false, true]) {
  test.describe(`axtape ${adapter ? 'with' : 'without'} the Lithent adapter`, () => {
    // The button row of axtape covers the tabs of the shop on a narrow page.
    test.use({ viewport: { width: 1280, height: 844 } });

    let server: ViteDevServer;
    let mcp: AxtapeMcpHandler;

    test.beforeAll(async () => {
      server = await createServer({
        ...config(adapter ? [] : [setupOf('axtape')]),
        cacheDir: resolve(work, `cache-${adapter}`),
        server: { host: '127.0.0.1', port: 0, fs: { strict: false } },
      });
      await server.listen();
      mcp = new AxtapeMcpHandler({ bridgeUrl: originOf(server) });
    });

    test.afterAll(() => server.close());

    const callTool = async (
      name: string,
      args: Record<string, unknown> = {}
    ): Promise<any> => {
      const { payload, isError } = await mcp.callTool(`axtape_${name}`, args);
      if (isError) throw new Error(`${name}: ${JSON.stringify(payload)}`);
      return payload;
    };

    /** Opens a page and returns a way to call the tools on it. */
    const open = async (page: Page, path: string) => {
      const sessionIds = async (): Promise<string[]> =>
        (await callTool('list_sessions')).sessions.map(
          (session: { sessionId: string }) => session.sessionId
        );
      // The page of the test before may not be gone yet.
      const others = await sessionIds();
      let sessionId: string | undefined;
      await page.goto(originOf(server) + path);
      await expect
        .poll(async () => {
          sessionId = (await sessionIds()).find(id => !others.includes(id));
          return sessionId;
        })
        .toBeTruthy();
      return (tool: string, args: Record<string, unknown> = {}) =>
        callTool(tool, { sessionId, ...args });
    };

    test('ax demo (scroll): the tools measure the drift', async ({
      page,
      browserName,
    }) => {
      const call = await open(page, '/');
      const position = async () => (await call('scroll_map')).page.scrollTop;
      await page.waitForSelector('.promo');
      await page.evaluate(() => window.scrollTo(0, 1200));
      await expect.poll(position).toBe(1200);
      const card = page.locator('.card:has-text("Tie Guan Yin")');
      await card.scrollIntoViewIfNeeded();
      const before = await position();
      await card.click();
      await page.waitForSelector('.product');
      await page.goBack();
      await page.waitForSelector('.promo');
      await expect.poll(position).toBeGreaterThan(before + 100);

      if (!adapter) return;
      // What was drawn late, and where that came from.
      const { adapterTraces } = await call('get_latest_tape');
      expect(adapterTraces.lithent.recentRenews).toContainEqual(
        expect.objectContaining({
          component: 'Promo',
          reason:
            browserName === 'chromium'
              ? '/src/components/Promo.tsx'
              : 'renew()',
        })
      );
    });

    test('ax demo (overlay): the tools name what covers the button', async ({
      page,
    }) => {
      const call = await open(page, '/products/silver-needle');
      await page.getByRole('button', { name: 'Add to cart' }).click();
      await page.click('.tabs a:has-text("Cart")');
      await page.waitForSelector('.checkout');

      const { anomalies } = await call('layout_audit');
      expect(anomalies).toHaveLength(1);
      expect(anomalies[0]).toMatchObject({
        code: 'CLICK_OCCLUDED',
        target: { label: 'Place order' },
        blocker: { selector: expect.stringContaining('div.toasts') },
      });
    });

    test(`ax demo (blocker): the tools ${adapter ? 'say why' : 'only say that'} the page stays`, async ({
      page,
    }) => {
      const call = await open(page, '/account');
      await page.getByLabel('Name').fill('Mina Kim');
      const { ok, urlBefore, urlAfter } = await call('act_and_trace', {
        action: 'click',
        selector: '.tabs a',
      });
      expect({ ok, urlAfter }).toEqual({ ok: true, urlAfter: urlBefore });
      await expect(page.getByRole('alertdialog')).toHaveCount(0);

      const { adapterTraces } = await call('get_latest_tape');
      if (adapter)
        expect(adapterTraces.lithent.router.blockers).toMatchObject([
          { state: 'blocked', destination: '/' },
        ]);
      else expect(adapterTraces?.lithent).toBeUndefined();
    });

    if (!adapter) return;

    for (const bug of ['blocker', 'overlay', 'scroll'] as const)
      test(`ax demo (${bug}): "Send to Agent" hands over what the page shows`, async ({
        page,
      }) => {
        const tape = await handOver(bug, page, originOf(server), mcp);
        const lines = linesOf(bug, tape);
        expect(causesOf(lines)).toEqual(causesOf(await recordedLinesOf(bug)));
        expect(JSON.stringify(tape)).not.toContain('Mina');
        if (bug !== 'scroll') return;
        // Both on one clock: the offer is drawn once its answer is there.
        const answer = lines.findLast(line => line.kind === 'answer')!;
        const drawn = lines.find(line => line.kind === 'drawn')!;
        expect(answer).toMatchObject({ path: '/api/promo' });
        expect(drawn.at).toBeGreaterThanOrEqual(answer.at!);
      });
  });
}
