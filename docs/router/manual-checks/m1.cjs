// M-1: the screen while a navigation loads, the last click wins, DC-7 on a
// params change, and RQ-17 for a panel mounted later.
const {
  M,
  chromium,
  startServer,
  stopServer,
  check,
  summary,
  wait,
} = require('./lib.cjs');

const dir = process.argv[2] || 'probe-base';
const port = Number(process.argv[3] || 43311);
const base = `http://localhost:${port}`;

const hydrated = async page => {
  await page.waitForLoadState('networkidle');
  await wait(300);
};

(async () => {
  const server = await startServer(`${M}/${dir}`, { port });
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const logs = [];
    const errors = [];
    page.on('console', m => logs.push(m.text()));
    page.on('pageerror', e => errors.push(String(e)));

    await page.goto(base + '/');
    await hydrated(page);
    const historyStart = await page.evaluate(() => history.length);

    // Home -> Pasta: for the loader's second the home page stays, with the bar.
    await page.click('main a[href="/pasta"]');
    await wait(400);
    const during = await page.evaluate(() => ({
      url: location.pathname,
      h1: document.querySelector('main h1')?.textContent,
      bar: !!document.querySelector('[role="progressbar"]'),
    }));
    check(
      'M-1',
      `[${dir}] while loading: the home page stays`,
      during.h1 === 'Welcome to your Lithent app',
      during.h1
    );
    check('M-1', `[${dir}] while loading: the progress bar shows`, during.bar);
    check(
      'M-1',
      `[${dir}] while loading: the URL has not changed`,
      during.url === '/',
      during.url
    );
    await page.waitForURL('**/pasta', { timeout: 5000 });
    const after = await page.evaluate(() => ({
      h1: document.querySelector('main h1')?.textContent,
      bar: !!document.querySelector('[role="progressbar"]'),
    }));
    check(
      'M-1',
      `[${dir}] the URL changes with the new page`,
      /Pasta/.test(after.h1 || '') && !after.bar,
      after.h1
    );

    // DC-7: params change keeps the page instance, the keyed list starts over.
    await page.selectOption('select[aria-label="Sort recipes"]', 'name');
    await page.fill('input[aria-label="Search recipes"]', 'p');
    await page.click('#probe-open-panel');
    await page.waitForSelector('#probe-panel');
    const panelOnPasta = await page.textContent('#probe-panel');
    const setupsBefore = await page.evaluate(() => globalThis.__categorySetups);
    const pastaState = await page.evaluate(() => ({
      sort: document.querySelector('select[aria-label="Sort recipes"]').value,
      search: document.querySelector('input[aria-label="Search recipes"]')
        .value,
    }));
    check(
      'M-1',
      `[${dir}] before the change the list state is set (sort name, search p)`,
      pastaState.sort === 'name' && pastaState.search === 'p',
      JSON.stringify(pastaState)
    );
    await page.evaluate(() => {
      document.querySelector('main ul').dataset.mark = 'pasta-list';
    });
    await page.click('header a[href="/soups"]');
    await page.waitForURL('**/soups', { timeout: 5000 });
    await page.waitForFunction(() =>
      /Soups/.test(document.querySelector('main h1')?.textContent || '')
    );
    const soups = await page.evaluate(() => ({
      setups: globalThis.__categorySetups,
      sort: document.querySelector('select[aria-label="Sort recipes"]').value,
      search: document.querySelector('input[aria-label="Search recipes"]')
        .value,
      panel: document.querySelector('#probe-panel')?.textContent,
      oldList: !!document.querySelector('[data-mark="pasta-list"]'),
      items: document.querySelectorAll('main ul li').length,
    }));
    check(
      'M-1',
      `[${dir}] /pasta -> /soups keeps the page instance (setup ran once)`,
      setupsBefore === 1 && soups.setups === 1,
      `setups ${setupsBefore} -> ${soups.setups}`
    );
    check(
      'M-1',
      `[${dir}] the kept instance shows the new data`,
      soups.items > 0 && soups.panel === 'soups:soups',
      `panel ${panelOnPasta} -> ${soups.panel}, ${soups.items} items`
    );
    check(
      'M-1',
      `[${dir}] the keyed list's state starts over (sort, search)`,
      soups.sort === 'time' && soups.search === '' && !soups.oldList,
      JSON.stringify(soups)
    );

    // The last click wins: Pasta then, while it loads, Desserts.
    await page.click('header a[href="/"]');
    await page.waitForURL(base + '/');
    await hydrated(page);
    await page.evaluate(() => {
      window.__seen = [];
      new MutationObserver(() => {
        const h1 = document.querySelector('main h1')?.textContent;
        if (h1 && !window.__seen.includes(h1)) window.__seen.push(h1);
      }).observe(document.body, {
        subtree: true,
        childList: true,
        characterData: true,
      });
    });
    const lengthBefore = await page.evaluate(() => history.length);
    await page.click('main a[href="/pasta"]');
    await wait(300);
    await page.click('main a[href="/desserts"]');
    await page.waitForURL('**/desserts', { timeout: 5000 });
    await wait(1500);
    const race = await page.evaluate(() => ({
      url: location.pathname,
      seen: window.__seen,
      length: history.length,
    }));
    check(
      'M-1',
      `[${dir}] a second click while loading: only the last page shows`,
      race.url === '/desserts' &&
        !race.seen.some(h => /Pasta/.test(h)) &&
        race.seen.some(h => /Desserts/.test(h)),
      JSON.stringify(race.seen)
    );
    check(
      'M-1',
      `[${dir}] the abandoned navigation adds no history entry`,
      race.length === lengthBefore + 1,
      `${lengthBefore} -> ${race.length}`
    );

    // RQ-17: a panel mounted later reads the right values in setup and first render.
    logs.length = 0;
    await page.click('#probe-open-panel');
    await page.waitForSelector('#probe-panel');
    const panelLogs = logs.filter(l => l.startsWith('[probe] panel'));
    check(
      'M-1',
      `[${dir}] a panel opened later logs the right values from setup on (RQ-17)`,
      panelLogs.length === 2 &&
        panelLogs.every(l => l.endsWith('desserts desserts')),
      panelLogs.join(' | ')
    );

    // The same on a first load (hydrated, not navigated).
    const fresh = await browser.newPage();
    const freshLogs = [];
    fresh.on('console', m => freshLogs.push(m.text()));
    await fresh.goto(base + '/soups');
    await hydrated(fresh);
    await fresh.click('#probe-open-panel');
    await fresh.waitForSelector('#probe-panel');
    const firstLoad = freshLogs.filter(l => l.startsWith('[probe] panel'));
    check(
      'M-1',
      `[${dir}] the same after a hydrated first load`,
      firstLoad.length === 2 && firstLoad.every(l => l.endsWith('soups soups')),
      firstLoad.join(' | ')
    );
    check(
      'M-1',
      `[${dir}] no page errors`,
      errors.length === 0,
      errors.join(' | ')
    );
    void historyStart;
  } finally {
    await browser.close();
    await stopServer(server);
  }
  summary();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
