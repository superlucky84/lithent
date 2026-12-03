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

    // DC-25: a route module (component, loader, handle) and a file its
    // loader uses, edited on a scrolled category page. Each keeps the page
    // (no reload) and the scroll; loader, data and handle edits show new
    // data without a reload, a component edit runs no loader.
    const categoryFile = 'src/routes/$category.tsx';
    const recipesFile = 'src/data/recipes.ts';
    const categoryBefore = read(categoryFile);
    const recipesBefore = read(recipesFile);
    const routeLogs = () => logs.filter(l => l.includes('[m5] loader ran'));
    const invalidations = () =>
      logs.filter(l => l.includes('[Lithent HMR] invalidating'));
    try {
      await page.setViewportSize({ width: 800, height: 400 });
      await page.goto('http://localhost:43302/pasta', {
        waitUntil: 'networkidle',
      });
      await wait(500);
      await page.evaluate(() => {
        window.__marker = 'kept';
        window.scrollTo(0, 150);
      });
      await wait(200);
      const scrolled = await page.evaluate(() => Math.round(window.scrollY));
      logs.length = 0;
      const stays = async (what, extra = '') => {
        await wait(500);
        const state = await page.evaluate(() => ({
          marker: window.__marker,
          y: Math.round(window.scrollY),
          url: location.pathname,
        }));
        check(
          'M-5',
          `dev: ${what}`,
          state.marker === 'kept' &&
            Math.abs(state.y - scrolled) <= 2 &&
            state.url === '/pasta' &&
            invalidations().length === 0,
          `${JSON.stringify(state)} want y ${scrolled}; ${invalidations().join(' / ')}${extra}`
        );
      };

      let category = categoryBefore.replace(
        '← All categories',
        '← Every category (HMR)'
      );
      write(categoryFile, category);
      await page.waitForSelector('text=Every category (HMR)', {
        timeout: 15000,
      });
      await stays('editing a route module component updates it in place');

      category = category.replace(
        'return { category, recipes: getRecipes(category.id) };',
        "console.log('[m5] loader ran');\n  return { category: { ...category, blurb: 'Blurb from the edited loader' }, recipes: getRecipes(category.id) };"
      );
      write(categoryFile, category);
      await page.waitForSelector('text=Blurb from the edited loader', {
        timeout: 15000,
      });
      await stays(
        'editing the loader runs it again: new data, no reload',
        `; loader runs ${routeLogs().length}`
      );

      const runs = routeLogs().length;
      category = category.replace(
        '← Every category (HMR)',
        '← Every category (HMR 2)'
      );
      write(categoryFile, category);
      await page.waitForSelector('text=Every category (HMR 2)', {
        timeout: 15000,
      });
      await wait(500);
      check(
        'M-5',
        'dev: a component edit in the route module runs no loader',
        routeLogs().length === runs,
        `loader runs ${runs} -> ${routeLogs().length}`
      );

      write(
        recipesFile,
        recipesBefore.replace(
          "name: 'Spaghetti Carbonara',",
          "name: 'Spaghetti Carbonara, edited',"
        )
      );
      await page.waitForSelector('text=Spaghetti Carbonara, edited', {
        timeout: 15000,
      });
      await stays(
        'editing a file the loader uses runs it again: new data, no reload',
        `; loader runs ${runs} -> ${routeLogs().length}`
      );

      write(
        categoryFile,
        category.replace(
          "(data ? data.category.name : 'Not found')",
          "(data ? data.category.name + ' (edited title)' : 'Not found')"
        )
      );
      await page.waitForFunction(
        () => document.title.includes('(edited title)'),
        null,
        { timeout: 15000 }
      );
      await stays('editing the handle updates the title, no reload');
    } finally {
      write(categoryFile, categoryBefore);
      write(recipesFile, recipesBefore);
      await wait(1500);
      await page.setViewportSize({ width: 1280, height: 720 });
    }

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
