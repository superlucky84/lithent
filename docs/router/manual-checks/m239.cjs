// M-2 (history, scroll, links), M-3 (SSR, hydration, statuses, escaping)
// and M-9 (render errors) on a probe copy.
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
const port = Number(process.argv[3] || 43313);
const base = `http://localhost:${port}`;
const near = (a, b) => Math.abs(a - b) <= 2;

const settle = async page => {
  await page.waitForLoadState('networkidle');
  await wait(300);
};
const scrollTo = async (page, y) => {
  await page.evaluate(y => window.scrollTo(0, y), y);
  await wait(150);
  return page.evaluate(() => Math.round(window.scrollY));
};
const until = (page, re) =>
  page.waitForFunction(
    src =>
      new RegExp(src).test(
        document.querySelector('main h1')?.textContent || ''
      ),
    re.source,
    { timeout: 5000 }
  );
const at = page =>
  page.evaluate(() => ({
    path: location.pathname,
    y: Math.round(window.scrollY),
    h1: document.querySelector('main h1')?.textContent,
  }));

(async () => {
  const server = await startServer(`${M}/${dir}`, { port });
  const browser = await chromium.launch();
  try {
    // ------------------------------------------------------------ M-2
    const context = await browser.newContext({
      viewport: { width: 1280, height: 720 },
    });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto(base + '/');
    await settle(page);

    const homeY = await scrollTo(page, 420);
    await page.click('main a[href="/pasta"]');
    await page.waitForURL('**/pasta');
    await settle(page);
    const pasta = await at(page);
    check(
      'M-2',
      `[${dir}] a new navigation starts at the top`,
      pasta.y === 0,
      JSON.stringify(pasta)
    );

    const pastaY = await scrollTo(page, 160);
    await page.click('main a[href="/pasta/pesto-pasta"]');
    await page.waitForURL('**/pesto-pasta');
    await settle(page);
    const recipe0 = await at(page);
    const recipeY = await scrollTo(page, 900);
    check(
      'M-2',
      `[${dir}] the recipe page opens at the top`,
      recipe0.y === 0,
      JSON.stringify(recipe0)
    );

    await page.goBack();
    await page.waitForURL('**/pasta');
    await until(page, /🍝 Pasta/);
    await wait(200);
    const back1 = await at(page);
    check(
      'M-2',
      `[${dir}] back: the category page at its scroll position`,
      back1.h1 === '🍝 Pasta' && near(back1.y, pastaY),
      `${JSON.stringify(back1)} want y ${pastaY}`
    );
    await page.goBack();
    await page.waitForURL(base + '/');
    await until(page, /Welcome/);
    await wait(200);
    const back2 = await at(page);
    check(
      'M-2',
      `[${dir}] back again: the home page at its scroll position`,
      back2.h1 === 'Welcome to your Lithent app' && near(back2.y, homeY),
      `${JSON.stringify(back2)} want y ${homeY}`
    );
    await page.goForward();
    await page.waitForURL('**/pasta');
    await until(page, /🍝 Pasta/);
    await wait(200);
    const fwd1 = await at(page);
    await page.goForward();
    await page.waitForURL('**/pesto-pasta');
    await until(page, /Pesto/);
    await wait(200);
    const fwd2 = await at(page);
    check(
      'M-2',
      `[${dir}] forward twice: each page at its scroll position`,
      near(fwd1.y, pastaY) && /Pesto/.test(fwd2.h1) && near(fwd2.y, recipeY),
      `${JSON.stringify(fwd1)} ${JSON.stringify(fwd2)}`
    );

    // Reload in the middle of a list.
    await page.goto(base + '/soups');
    await settle(page);
    const listY = await scrollTo(page, 700);
    await page.reload();
    await settle(page);
    const reloaded = await at(page);
    check(
      'M-2',
      `[${dir}] reload in the middle of a page returns there`,
      near(reloaded.y, listY),
      `${JSON.stringify(reloaded)} want y ${listY}`
    );

    // Modified and middle clicks are left to the browser (a new tab).
    const clicks = [];
    page.on(
      'console',
      m => m.text().startsWith('{"click"') && clicks.push(JSON.parse(m.text()))
    );
    for (const [name, options, newTab] of [
      ['Ctrl+click', { modifiers: ['Control'] }, true],
      ['middle click', { button: 'middle' }, true],
      // Cmd on macOS. Chromium on Linux opens Meta+click in the same tab, so
      // here the check is that the router leaves the click to the browser.
      ['Meta+click', { modifiers: ['Meta'] }, false],
    ]) {
      await page.goto(base + '/soups');
      await settle(page);
      await page.evaluate(() => {
        for (const type of ['click', 'auxclick'])
          window.addEventListener(type, e =>
            console.log(
              JSON.stringify({
                click: type,
                prevented: e.defaultPrevented,
                button: e.button,
                ctrl: e.ctrlKey,
                meta: e.metaKey,
              })
            )
          );
      });
      clicks.length = 0;
      const [tab] = await Promise.all([
        context.waitForEvent('page', { timeout: 3000 }).catch(() => null),
        page.click('header a[href="/pasta"]', options),
      ]);
      await wait(500);
      if (tab) await tab.waitForLoadState();
      const event = clicks[0] || {};
      if (newTab) {
        const stay = await at(page);
        check(
          'M-2',
          `[${dir}] ${name} opens a new tab and leaves this page`,
          !!tab &&
            tab.url().endsWith('/pasta') &&
            stay.path === '/soups' &&
            event.prevented === false,
          `${tab ? tab.url() : 'no tab'}; here ${stay.path}; ${JSON.stringify(event)}`
        );
      } else {
        check(
          'M-2',
          `[${dir}] ${name}: the router leaves it to the browser (not prevented)`,
          event.prevented === false && event.meta === true,
          JSON.stringify(event)
        );
      }
      if (tab) await tab.close();
    }
    await page.goto(base + '/soups');
    await settle(page);

    // NavLink marks the current location.
    const current = await page.evaluate(() =>
      [...document.querySelectorAll('header nav a')].map(
        a => `${a.getAttribute('href')}=${a.getAttribute('aria-current')}`
      )
    );
    check(
      'M-2',
      `[${dir}] NavLink has aria-current="page" on the current location`,
      current.includes('/soups=page') && current.includes('/pasta=null'),
      current.join(' ')
    );
    check(
      'M-2',
      `[${dir}] no page errors`,
      errors.length === 0,
      errors.join(' | ')
    );
    await context.close();

    // ------------------------------------------------------------ M-3
    const http = await (await browser.newContext()).request;
    const res = await http.get(base + '/pasta');
    const html = await res.text();
    check(
      'M-3',
      `[${dir}] page source has the loader's markup`,
      res.status() === 200 &&
        html.includes('Spaghetti Carbonara') &&
        html.includes('<h1'),
      `status ${res.status()}`
    );
    check(
      'M-3',
      `[${dir}] page source has the serialized state`,
      /window\.__lithentRouterState = \{.*"loaderData"/.test(html)
    );

    const served = server.out.length;
    const browserLogs = [];
    const hydratePage = await browser.newPage();
    hydratePage.on('console', m => browserLogs.push(m.text()));
    await hydratePage.goto(base + '/pasta');
    await settle(hydratePage);
    const serverLog = server.out.slice(served);
    check(
      'M-3',
      `[${dir}] first load: the loader ran on the server, not again in the browser`,
      serverLog.includes('[probe] category loader pasta') &&
        !browserLogs.some(l => l.includes('[probe] category loader')),
      `browser logs: ${browserLogs.filter(l => l.includes('[probe]')).join(' | ') || 'none'}`
    );
    await hydratePage.click('header a[href="/soups"]');
    await hydratePage.waitForURL('**/soups');
    check(
      'M-3',
      `[${dir}] control: the next navigation runs it in the browser`,
      browserLogs.some(l => l.includes('[probe] category loader soups'))
    );
    await hydratePage.close();

    for (const [url, want] of [
      ['/no/such/page', 404],
      ['/nope', 404],
      ['/pasta/nope', 404],
      ['/pasta?boom', 500],
    ]) {
      const r = await http.get(base + url);
      check(
        'M-3',
        `[${dir}] ${url} answers ${want}`,
        r.status() === want,
        `got ${r.status()}`
      );
    }

    const evil =
      '/pasta?q=' + encodeURIComponent('</script><script>alert(1)</script>');
    const evilHtml = await (await http.get(base + evil)).text();
    check(
      'M-3',
      `[${dir}] a query cannot close the inline script`,
      !evilHtml.includes('</script><script>alert(1)'),
      evilHtml
        .match(/__lithentRouterState = .{0,0}[^<]*search[^,]*/)?.[0]
        ?.slice(0, 160)
    );
    const evilPage = await browser.newPage();
    let dialog = false;
    evilPage.on('dialog', d => {
      dialog = true;
      d.dismiss();
    });
    await evilPage.goto(base + evil);
    await settle(evilPage);
    check(
      'M-3',
      `[${dir}] the browser runs no injected script and hydrates`,
      !dialog && /Pasta/.test(await evilPage.textContent('main h1'))
    );
    await evilPage.close();

    // ------------------------------------------------------------ M-9
    const ep = await browser.newPage();
    const epErrors = [];
    ep.on('pageerror', e => epErrors.push(String(e)));
    await ep.goto(base + '/pasta/pesto-pasta');
    await settle(ep);
    await ep.click('#probe-crash');
    await ep.waitForSelector('#recipe-error', { timeout: 5000 });
    const crashed = await ep.evaluate(() => ({
      header: document
        .querySelector('header')
        ?.textContent.includes('Lithent Recipes'),
      spacer: !!document.querySelector('#probe-spacer'),
      recipe: !!document.querySelector('#probe-crash'),
      htmls: document.querySelectorAll('html, body').length,
    }));
    check(
      'M-9',
      `[${dir}] a render throw shows the recipe's ErrorBoundary, layout kept`,
      crashed.header &&
        crashed.spacer &&
        !crashed.recipe &&
        crashed.htmls === 2,
      JSON.stringify(crashed)
    );
    await ep.click('header a[href="/soups"]');
    await ep.waitForURL('**/soups');
    await ep.waitForFunction(() =>
      /Soups/.test(document.querySelector('main h1')?.textContent || '')
    );
    const away = await ep.evaluate(
      () => !!document.querySelector('#recipe-error')
    );
    check('M-9', `[${dir}] another link clears the error view`, !away);
    await ep.goBack();
    await ep.waitForURL('**/pesto-pasta');
    await ep.waitForSelector('#probe-crash', { timeout: 5000 });
    const again = await ep.evaluate(() => ({
      error: !!document.querySelector('#recipe-error'),
      h1: document.querySelector('main h1')?.textContent,
    }));
    check(
      'M-9',
      `[${dir}] coming back shows the recipe normally`,
      !again.error && /Pesto/.test(again.h1),
      JSON.stringify(again)
    );
    check(
      'M-9',
      `[${dir}] the thrown render error reaches no page error handler`,
      epErrors.length === 0,
      epErrors.join(' | ')
    );

    const first = await http.get(base + '/pasta/pesto-pasta?crash');
    const firstHtml = await first.text();
    check(
      'M-9',
      `[${dir}] a route that throws from the first load answers 500 with the error view`,
      first.status() === 500 &&
        firstHtml.includes('This recipe failed to draw.'),
      `status ${first.status()}`
    );
    const fp = await browser.newPage();
    const fpErrors = [];
    fp.on('pageerror', e => fpErrors.push(String(e)));
    await fp.goto(base + '/pasta/pesto-pasta?crash');
    await settle(fp);
    await wait(500);
    const kept = await fp.evaluate(() => ({
      error: document.querySelectorAll('#recipe-error').length,
      header: document.querySelectorAll('header').length,
      htmls: document.querySelectorAll('html, body').length,
      title: document.title,
    }));
    // Hydrated: a client navigation works from the error page.
    await fp.click('header a[href="/soups"]');
    await fp.waitForURL('**/soups', { timeout: 5000 });
    check(
      'M-9',
      `[${dir}] after hydration the same error view stays`,
      kept.error === 1 && kept.header === 1 && kept.htmls === 2,
      JSON.stringify(kept)
    );
    check('M-9', `[${dir}] the hydrated error page navigates on`, true);
    check(
      'M-9',
      `[${dir}] no page errors on the first-load error page`,
      fpErrors.length === 0,
      fpErrors.join(' | ')
    );
  } finally {
    await browser.close();
    await stopServer(server);
  }
  summary();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
