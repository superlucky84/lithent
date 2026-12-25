import { execFile } from 'node:child_process';
import { readFile, rm, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { Server, ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { extname, resolve } from 'node:path';
import { promisify } from 'node:util';
import { chromium } from '@playwright/test';
import type { Page } from '@playwright/test';
import { replayTape } from '@axtape/core/repro';
import type { RecorderTapeV1 } from '@axtape/core/recorder';
import type {
  LithentRecorderEvent,
  LithentRecorderTrace,
  RecordedRouteCall,
} from '@lithent/router/recorder';
import { build } from 'vite';
import { test, expect } from './test';

/**
 * docs/ax-recorder Phase 7: `@lithent/router/recorder` with the published
 * `@axtape/core`, in a production build of one app on both cores.
 */

const repo = resolve(import.meta.dirname, '..');
const TYPES: Record<string, string> = {
  '.html': 'text/html',
  '.js': 'text/javascript',
};

/** The replayer of axtape drives Chromium only. */
const chrome = () => process.env.LITHENT_CHROME ?? chromium.executablePath();

let server: Server;
let origin: string;
let outDir: string;
let fixed = false;
/** Milliseconds until `/api/<path>` answers. */
let delays: Record<string, number> = {};
let tapes: RecorderTapeV1[] = [];

test.beforeAll(async ({}, info) => {
  const core =
    info.project.name === 'concurrent'
      ? 'lithentConcurrent/dist/lithentConcurrent.mjs'
      : 'dist/lithent.mjs';
  outDir = resolve(repo, `.e2e-work/ax-recorder-${info.project.name}`);
  const router = (file: string) =>
    resolve(repo, `packages/router/dist/${file}.mjs`);
  // The dev server of another file sets it in this worker, and the build would
  // keep the development messages.
  delete process.env.NODE_ENV;
  await build({
    configFile: false,
    logLevel: 'error',
    root: resolve(repo, 'e2e/fixtures/ax-recorder'),
    oxc: { jsx: { runtime: 'automatic', importSource: 'lithent' } },
    resolve: {
      alias: [
        { find: /^lithent$/, replacement: resolve(repo, core) },
        { find: /^@lithent\/router$/, replacement: router('lithentRouter') },
        {
          find: /^@lithent\/router\/recorder$/,
          replacement: router('recorder'),
        },
      ],
    },
    build: { outDir, emptyOutDir: true },
  });
  const answer = (res: ServerResponse, type: string, body: string | Buffer) => {
    res.setHeader('Content-Type', type);
    res.end(body);
  };
  server = createServer(async (req, res) => {
    const { pathname } = new URL(req.url!, 'http://localhost');
    if (pathname === '/tapes') {
      let body = '';
      for await (const chunk of req) body += chunk;
      tapes.push(JSON.parse(body));
      return answer(res, 'text/plain', 'ok');
    }
    if (pathname.startsWith('/api/')) {
      const path = pathname.slice(5);
      setTimeout(
        () => answer(res, 'text/plain', path.split('/')[1]),
        delays[path] ?? 0
      );
      return;
    }
    const file = extname(pathname) ? pathname.slice(1) : 'index.html';
    const body = await readFile(resolve(outDir, file));
    answer(
      res,
      TYPES[extname(file)],
      file === 'index.html'
        ? String(body).replace(
            '<head>',
            `<head><script>FIXED=${fixed}</script>`
          )
        : body
    );
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

test.afterAll(async () => {
  await new Promise(done => server.close(done));
  await rm(outDir, { recursive: true, force: true });
});

test.beforeEach(() => {
  fixed = false;
  delays = {};
  tapes = [];
});

const tapeOf = (page: Page) =>
  page.evaluate(() => window.recorderFixture.tape()) as Promise<RecorderTapeV1>;
const traceOf = (tape: RecorderTapeV1) =>
  tape.adapterTraces!.lithent as LithentRecorderTrace;
/** Waits for the position and for the next frame, which brings its event. */
const scrolledTo = async (page: Page, y: number) => {
  await expect
    .poll(() => page.evaluate(() => Math.round(window.scrollY)))
    .toBe(y);
  await page.evaluate(
    () => new Promise(done => requestAnimationFrame(() => done(null)))
  );
};
const isLoader = (event: LithentRecorderEvent): event is RecordedRouteCall =>
  event.kind === 'loader';

const replay = (tape: RecorderTapeV1, selector: string, text: string) =>
  replayTape(tape as never, {
    url: origin,
    expect: { selector, text },
    executablePath: chrome(),
  });

const races = [
  {
    name: 'router loaders',
    clicks: ['a', 'b'],
    api: 'search',
    late: { result: 'aborted', route: 'search' },
  },
  {
    name: 'two fetchers',
    clicks: ['day', 'month'],
    api: 'totals',
    late: { result: 'ok', route: 'totals' },
  },
];

for (const { name, clicks, api, late } of races) {
  test(`records and replays a race between ${name}`, async ({
    page,
    browserName,
  }, info) => {
    test.skip(browserName !== 'chromium', 'axtape replays in Chromium only');
    const [first, last] = clicks;
    const out = api === 'search' ? '#search' : '#total';
    delays = { [`${api}/${first}`]: 600, [`${api}/${last}`]: 60 };
    await page.goto(origin);
    await page.click(`#${first}`);
    await page.click(`#${last}`);
    await expect(page.locator(out)).toHaveText(last);
    await expect(page.locator(out)).toHaveText(first); // the late answer
    const tape = await tapeOf(page);

    // Lithent's events and the clicks tell one story on one clock.
    const { events } = traceOf(tape);
    const loaders = events.filter(isLoader);
    expect(loaders).toEqual([
      expect.objectContaining(late),
      expect.objectContaining({ result: 'ok' }),
    ]);
    expect(loaders[0].done).toBeGreaterThan(loaders[1].done!);
    const t = (at: number) => at - Date.parse(tape.startedAt!);
    const clicked = tape.events.filter(event => event.kind === 'click');
    expect(clicked).toHaveLength(2);
    clicked.forEach((click, i) => {
      expect(t(loaders[i].at)).toBeGreaterThanOrEqual(click.t);
      expect(t(loaders[i].at)).toBeLessThan(click.t + 60);
    });

    // The server that answers the replay is fast.
    delays = {};
    const before = await replay(tape, out, last);
    expect([before.status, before.expectation?.actual]).toEqual([
      'REPRODUCED',
      first,
    ]);
    fixed = true;
    const after = await replay(tape, out, last);
    expect([after.status, after.expectation?.actual]).toEqual(['FIXED', last]);
    expect(after.requests).toEqual({
      replayed: 2,
      missing: [],
      unrecorded: 0,
    });

    if (api !== 'search') return;
    // The command that people and agents use reads the same tape.
    const file = info.outputPath('tape.json');
    await writeFile(file, JSON.stringify(tape));
    const { stdout } = await promisify(execFile)(
      process.execPath,
      [
        resolve(repo, 'node_modules/@axtape/core/dist/cli/cli.js'),
        ...['repro', file, '--url', origin, '--json'],
        ...['--expect', `${out}=${last}`],
      ],
      {
        env: {
          ...process.env,
          AXTAPE_CHROME_PATH: chrome(),
        },
      }
    );
    expect(JSON.parse(stdout).status).toBe('FIXED');
  });
}

test('sends one tape per error screen, and none for an unknown address', async ({
  page,
}) => {
  await page.goto(origin);
  await page.click('#missing');
  await expect(page.locator('#failure')).toHaveText('404');
  const screens = [
    ['broken', '#failure', 'loader failed'],
    ['crash', '#failure', 'render failed'],
    ['widget', '#fallback', 'widget failed'],
  ];
  for (const [link, selector, text] of screens) {
    await page.goto(origin);
    await page.click(`#${link}`);
    await expect(page.locator(selector)).toHaveText(text);
  }
  await expect.poll(() => tapes.length).toBe(3);
  await page.goto(`${origin}/no/such/page`);
  await expect(page.locator('#failure')).toHaveText('404');
  expect((await tapeOf(page)).adapterTraces).toMatchObject({
    lithent: {
      events: [{ kind: 'navigation' }, { kind: 'error', status: 404 }],
    },
  });
  expect(tapes).toHaveLength(3);
  expect(
    tapes.map(tape =>
      traceOf(tape)
        .events.filter(event => event.kind === 'error')
        .map(event => event.message)
    )
  ).toEqual([
    ['Error: loader failed'],
    ['Error: render failed'],
    ['Error: render failed'],
  ]);
});

test('records back, the restored scroll position, and no typed or passed value', async ({
  page,
}) => {
  await page.goto(origin);
  await page.fill('#email', 'jane@example.com');
  await page.click('#save');
  await expect(page).toHaveURL(`${origin}/`);
  await page.evaluate(() =>
    window.recorderFixture.bridge.callTool('save_note', { text: 'M4RK' })
  );
  await page.click('#long');
  await expect(page.getByText('tall')).toBeVisible();
  await page.evaluate(() => {
    window.scrollTo(0, 1500);
    document.getElementById('home')!.click();
  });
  await expect(page.locator('#email')).toBeVisible();
  await scrolledTo(page, 0);
  await page.goBack();
  await scrolledTo(page, 1500);

  const tape = await tapeOf(page);
  const { events } = traceOf(tape);
  expect(JSON.stringify(tape)).not.toContain('jane');
  expect(JSON.stringify(tape)).not.toContain('M4RK');
  expect(events).toContainEqual(
    expect.objectContaining({
      kind: 'agentAction',
      tool: 'save_note',
      args: ['text'],
      result: 'ok',
    })
  );
  expect(events).toContainEqual(
    expect.objectContaining({
      kind: 'navigation',
      path: '/notes',
      method: 'POST',
      to: '/',
      result: 'ok',
    })
  );
  const back = events.findIndex(
    event =>
      event.kind === 'navigation' &&
      event.action === 'POP' &&
      event.path === '/long'
  );
  expect(events[back + 1]).toMatchObject({ kind: 'scroll', y: 1500 });
});
