// M-4: typing in the header while the router draws 6,000 rows, on the
// concurrent probe and the base probe. Per run: each key's input delay
// (handler time minus event time), the longest gap between animation frames,
// the long tasks, and whether every character arrived. Two pages: rows as
// plain elements in one component (/rows) and one component per row (/rows-c).
// Pass (DC-26): no lost characters, the concurrent core handles keys sooner
// than base, the same final screen. Frame gaps are printed, not checked: one
// commit of a large screen blocks on both cores (lithent-concurrent RC-10).
const crypto = require('crypto');
const {
  M,
  chromium,
  startServer,
  stopServer,
  check,
  summary,
  wait,
} = require('./lib.cjs');

const runs = Number(process.argv[2] || 5);
const text = 'the quick brown fox jumps over the lazy dog';

const measure = async (browser, port, link, start = '/') => {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  await page.goto(`http://localhost:${port}${start}`);
  await page.waitForLoadState('networkidle');
  await wait(start === '/' ? 300 : 1500);
  await page.evaluate(link => {
    window.__delays = [];
    window.__long = [];
    window.__gap = 0;
    const input = document.querySelector('#probe-input');
    input.addEventListener('keydown', e =>
      window.__delays.push(performance.now() - e.timeStamp)
    );
    new PerformanceObserver(list => {
      for (const entry of list.getEntries()) window.__long.push(entry.duration);
    }).observe({ type: 'longtask' });
    let last = performance.now();
    const frame = now => {
      window.__gap = Math.max(window.__gap, now - last);
      last = now;
      if (!window.__stop) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    input.focus();
    window.__start = performance.now();
    new MutationObserver((_, observer) => {
      const rows = document.querySelectorAll('#rows tr');
      const want = link.includes('next') ? 'Row 6000' : 'Row 5999';
      if (
        rows.length === 6000 &&
        rows[5999].querySelector('.label')?.textContent === want
      ) {
        window.__drawn = performance.now() - window.__start;
        observer.disconnect();
      }
    }).observe(document.body, { subtree: true, childList: true });
    // A click on the link that keeps the focus in the input.
    document.querySelector(link).click();
  }, link);
  await page.keyboard.type(text, { delay: 8 });
  const want = link.includes('next') ? 'Row 6000' : 'Row 5999';
  await page.waitForFunction(
    want =>
      document.querySelector('#rows tr:nth-child(6000) .label')?.textContent ===
      want,
    want,
    { timeout: 15000 }
  );
  await wait(300);
  const result = await page.evaluate(() => {
    window.__stop = true;
    return {
      value: document.querySelector('#probe-input').value,
      delays: window.__delays,
      long: window.__long,
      gap: window.__gap,
      drawn: window.__drawn,
      rows: document.querySelectorAll('#rows tr').length,
      screen: document.querySelector('main').innerHTML,
    };
  });
  await page.close();
  return { ...result, errors };
};

const stats = list => {
  const sorted = [...list].sort((a, b) => a - b);
  return {
    max: Math.round(sorted[sorted.length - 1] || 0),
    p50: Math.round(sorted[Math.floor(sorted.length / 2)] || 0),
  };
};

(async () => {
  const browser = await chromium.launch();
  const report = {};
  for (const [name, port] of [
    ['probe-conc', 43321],
    ['probe-base', 43322],
  ]) {
    const server = await startServer(`${M}/${name}`, { port });
    try {
      for (const [page, link, start] of [
        ['rows', '#probe-rows', '/'],
        ['rows-c', '#probe-rows-c', '/'],
        ['rows?offset=1', '#probe-rows-next', '/rows'],
        ['rows-c?offset=1', '#probe-rows-c-next', '/rows-c'],
      ]) {
        const all = [];
        for (let i = 0; i < runs; i++)
          all.push(await measure(browser, port, link, start));
        const key = `${name} /${page}`;
        report[key] = {
          keyDelay: stats(all.flatMap(r => r.delays)),
          frameGap: stats(all.map(r => r.gap)),
          longTask: stats(all.flatMap(r => r.long)),
          longTasksPerRun: Math.round(
            all.reduce((n, r) => n + r.long.length, 0) / runs
          ),
          drawn: stats(all.map(r => r.drawn)),
          allTyped: all.every(r => r.value === text),
          values: all.filter(r => r.value !== text).map(r => r.value),
          rows: all.every(r => r.rows === 6000),
          screen: crypto
            .createHash('sha1')
            .update(all[0].screen)
            .digest('hex')
            .slice(0, 12),
          sameEachRun: all.every(r => r.screen === all[0].screen),
          errors: all.flatMap(r => r.errors),
        };
        console.log(key, JSON.stringify(report[key]));
      }
    } finally {
      await stopServer(server);
    }
  }

  // Observation, not part of M-4: an input without `value` in the layout.
  const server = await startServer(`${M}/probe-base`, { port: 43323 });
  const page = await browser.newPage();
  await page.goto('http://localhost:43323/');
  await page.waitForLoadState('networkidle');
  await wait(300);
  await page.fill('#probe-uncontrolled', 'kept?');
  await page.evaluate(() =>
    document.querySelector('header a[href="/soups"]').click()
  );
  await wait(200);
  const uncontrolled = await page.inputValue('#probe-uncontrolled');
  await page.close();
  await stopServer(server);
  await browser.close();

  for (const route of ['rows', 'rows-c', 'rows?offset=1', 'rows-c?offset=1']) {
    const c = report[`probe-conc /${route}`];
    const b = report[`probe-base /${route}`];
    check(
      'M-4',
      `/${route} concurrent: every typed character arrives, in order`,
      c.allTyped,
      c.values.join(' | ')
    );
    check(
      'M-4',
      `/${route} concurrent handles keys sooner than base`,
      c.keyDelay.max < b.keyDelay.max,
      `key delay max ${c.keyDelay.max}ms (base ${b.keyDelay.max}ms), p50 ${c.keyDelay.p50}ms (base ${b.keyDelay.p50}ms)`
    );
    console.log(
      `  /${route} recorded: frame gap max ${c.frameGap.max}ms (base ${b.frameGap.max}ms), long task max ${c.longTask.max}ms (base ${b.longTask.max}ms)`
    );
    check(
      'M-4',
      `/${route} base: every typed character arrives too`,
      b.allTyped,
      b.values.join(' | ')
    );
    check(
      'M-4',
      `/${route} both cores draw the same final screen`,
      c.screen === b.screen &&
        c.sameEachRun &&
        b.sameEachRun &&
        c.rows &&
        b.rows,
      `${c.screen} / ${b.screen}`
    );
    check(
      'M-4',
      `/${route} no page errors`,
      !c.errors.length && !b.errors.length,
      [...c.errors, ...b.errors].join(' | ')
    );
  }
  console.log(
    `\nobservation: an input without value in the header after a navigation starts: "${uncontrolled}" (typed "kept?")`
  );
  summary();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
