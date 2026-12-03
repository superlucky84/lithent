// M-5: dev server HMR, routes.ts reload, production chunks per route.
const fs = require('fs');
const {
  M,
  chromium,
  startServer,
  stopServer,
  check,
  summary,
  wait,
} = require('./lib.cjs');

const app = M + '/app';
const read = f => fs.readFileSync(app + '/' + f, 'utf8');
const write = (f, s) => fs.writeFileSync(app + '/' + f, s);

(async () => {
  const browser = await chromium.launch();

  // --- production: one chunk per route, the first load gets only its own ---
  const manifest = JSON.parse(read('dist/client/lithent-router-manifest.json'));
  const routeFiles = Object.fromEntries(
    Object.entries(manifest).map(([id, entry]) => [id, entry.file])
  );
  const distinct = new Set(Object.values(routeFiles));
  check(
    'M-5',
    'production: every route has its own chunk',
    distinct.size === Object.keys(routeFiles).length,
    JSON.stringify(routeFiles)
  );

  let server = await startServer(app, { port: 43301, prod: true });
  const expectations = [
    ['/', ['root', 'routes/_index']],
    ['/pasta', ['root', 'routes/$category']],
    ['/pasta/pesto-pasta', ['root', 'routes/$category_.$recipe']],
  ];
  for (const [url, ids] of expectations) {
    const context = await browser.newContext();
    const page = await context.newPage();
    const got = new Set();
    page.on('request', request => {
      const path = new URL(request.url()).pathname.slice(1);
      for (const [id, file] of Object.entries(routeFiles)) {
        if (path === file) got.add(id);
      }
    });
    await page.goto('http://localhost:43301' + url, {
      waitUntil: 'networkidle',
    });
    const fetched = [...got].sort();
    check(
      'M-5',
      `production: first load of ${url} fetches only its route chunks`,
      JSON.stringify(fetched) === JSON.stringify([...ids].sort()),
      fetched.join(', ')
    );

    if (url === '/') {
      // The next route's chunk arrives when the user goes there.
      await page.click('a[href="/soups"]');
      await page.waitForURL('**/soups');
      await page.waitForLoadState('networkidle');
      check(
        'M-5',
        'production: the category chunk loads on navigation',
        got.has('routes/$category') && !got.has('routes/$category_.$recipe'),
        [...got].sort().join(', ')
      );
    }
    await context.close();
  }
  await stopServer(server);

  // --- development: HMR keeps the page, routes.ts reloads it ---
  const indexFile = 'src/routes/_index.tsx';
  const routesFile = 'src/routes.ts';
  const indexBefore = read(indexFile);
  const routesBefore = read(routesFile);
  try {
    server = await startServer(app, { port: 43302, prod: false });
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    await page.goto('http://localhost:43302/', { waitUntil: 'networkidle' });
    await page.waitForFunction(() => window.__lithentRouterState !== undefined);
    await wait(500);
    await page.evaluate(() => (window.__marker = 'kept'));

    const logs = [];
    page.on('console', m => logs.push(m.text()));

    // HMR: a component file without route exports keeps the page.
    const countersFile = 'src/components/Counters.tsx';
    const countersBefore = read(countersFile);
    await page.evaluate(() => (window.__marker = 'kept'));
    write(
      countersFile,
      countersBefore.replace('Manual mode</h3>', 'Counter edited by HMR</h3>')
    );
    await page.waitForSelector('text=Counter edited by HMR', {
      timeout: 15000,
    });
    check(
      'M-5',
      'dev: editing a component file updates it by HMR (no reload)',
      (await page.evaluate(() => window.__marker)) === 'kept'
    );
    await wait(1000);
    write(countersFile, countersBefore);
    await page.waitForSelector('text=Counter edited by HMR', {
      state: 'detached',
      timeout: 15000,
    });

    // HMR: a route module (it exports loader and handle besides the component).
    await page.evaluate(() => (window.__marker = 'kept'));
    logs.length = 0;
    write(
      indexFile,
      indexBefore.replace(
        'Welcome to your Lithent app',
        'Welcome, edited by HMR'
      )
    );
    await page.waitForSelector('text=Welcome, edited by HMR', {
      timeout: 15000,
    });
    await wait(500);
    const kept = await page.evaluate(() => window.__marker);
    check(
      'M-5',
      'dev: editing a route component updates it by HMR (no reload)',
      kept === 'kept',
      `marker: ${kept}; console: ${logs.filter(l => /HMR|vite/i.test(l)).join(' / ')}`
    );

    // routes.ts: add a route to a new file, then open its URL.
    await page.goto('http://localhost:43302/', { waitUntil: 'networkidle' });
    await page.evaluate(() => (window.__marker = 'kept'));
    fs.writeFileSync(
      app + '/src/manual-extra.tsx',
      "import { mount } from 'lithent';\nexport default mount(() => () => <h1>Extra route works</h1>);\n"
    );
    await wait(1000);
    await page.evaluate(() => (window.__marker = 'kept'));
    write(
      routesFile,
      routesBefore
        .replace(
          'export default flatRoutes() satisfies Promise<RouteConfig>;',
          "export default [...(await flatRoutes()), route('extra-manual', 'manual-extra.tsx')] satisfies RouteConfig;"
        )
        .replace(
          'import { flatRoutes }',
          "import { route } from '@lithent/router/routes';\nimport { flatRoutes }"
        )
    );
    // The plugin reloads the page when routes.ts changes.
    await page.waitForFunction(() => window.__marker === undefined, null, {
      timeout: 15000,
    });
    check('M-5', 'dev: changing routes.ts reloads the page', true);
    const response = await page.goto('http://localhost:43302/extra-manual', {
      waitUntil: 'networkidle',
    });
    const heading = await page.evaluate(
      () => document.querySelector('h1')?.textContent
    );
    check(
      'M-5',
      'dev: the route added in routes.ts opens after the reload',
      response.status() === 200 && heading === 'Extra route works',
      `${response.status()} h1: ${heading}`
    );
    check(
      'M-5',
      'dev: no page errors',
      errors.length === 0,
      errors.join(' | ')
    );
  } finally {
    write(indexFile, indexBefore);
    write(routesFile, routesBefore);
    fs.rmSync(app + '/src/manual-extra.tsx', { force: true });
    await stopServer(server);
  }

  await browser.close();
  summary();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
