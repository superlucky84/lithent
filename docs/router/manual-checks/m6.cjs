// M-6: React Router's flat routes examples (reactrouter.com/how-to/file-route-
// conventions, 8.5.3), each as its own app with `export default flatRoutes()`,
// built for production. Every URL of the doc's tables is opened over HTTP
// (SSR) and in the browser (hydrated first load and client navigation); each
// page shows its chain of matched route files, compared with the table.
// The last app mixes the folder convention from the router's docs example,
// flatRoutes({ rootDirectory: 'pages' }) and a route() to an .mdx file.
const fs = require('fs');
const { spawnSync } = require('child_process');
const {
  M,
  repo,
  chromium,
  startServer,
  stopServer,
  check,
  summary,
  wait,
} = require('./lib.cjs');

const app = M + '/app';
const R = f => `routes/${f}`;

// [name, files, [url, chain (layouts then the matched route), params?][]]
const scenarios = [
  [
    'basic',
    ['_index.tsx', 'about.tsx'],
    [
      ['/', [R('_index.tsx')]],
      ['/about', [R('about.tsx')]],
    ],
  ],
  [
    'dot-delimiters',
    [
      '_index.tsx',
      'about.tsx',
      'concerts.trending.tsx',
      'concerts.salt-lake-city.tsx',
      'concerts.san-diego.tsx',
    ],
    [
      ['/', [R('_index.tsx')]],
      ['/about', [R('about.tsx')]],
      ['/concerts/trending', [R('concerts.trending.tsx')]],
      ['/concerts/salt-lake-city', [R('concerts.salt-lake-city.tsx')]],
      ['/concerts/san-diego', [R('concerts.san-diego.tsx')]],
    ],
  ],
  [
    'dynamic-segments',
    ['_index.tsx', 'about.tsx', 'concerts.$city.tsx', 'concerts.trending.tsx'],
    [
      ['/', [R('_index.tsx')]],
      ['/about', [R('about.tsx')]],
      ['/concerts/trending', [R('concerts.trending.tsx')]],
      [
        '/concerts/salt-lake-city',
        [R('concerts.$city.tsx')],
        { city: 'salt-lake-city' },
      ],
      ['/concerts/san-diego', [R('concerts.$city.tsx')], { city: 'san-diego' }],
    ],
  ],
  [
    'nested-routes',
    [
      '_index.tsx',
      'about.tsx',
      'concerts._index.tsx',
      'concerts.$city.tsx',
      'concerts.trending.tsx',
      'concerts.tsx',
    ],
    [
      ['/', [R('_index.tsx')]],
      ['/about', [R('about.tsx')]],
      ['/concerts', [R('concerts.tsx'), R('concerts._index.tsx')]],
      ['/concerts/trending', [R('concerts.tsx'), R('concerts.trending.tsx')]],
      [
        '/concerts/salt-lake-city',
        [R('concerts.tsx'), R('concerts.$city.tsx')],
      ],
    ],
  ],
  [
    'nested-urls-without-layout',
    [
      '_index.tsx',
      'about.tsx',
      'concerts.$city.tsx',
      'concerts.trending.tsx',
      'concerts.tsx',
      'concerts_.mine.tsx',
    ],
    [
      ['/', [R('_index.tsx')]],
      ['/about', [R('about.tsx')]],
      ['/concerts/mine', [R('concerts_.mine.tsx')]],
      ['/concerts/trending', [R('concerts.tsx'), R('concerts.trending.tsx')]],
      [
        '/concerts/salt-lake-city',
        [R('concerts.tsx'), R('concerts.$city.tsx')],
      ],
    ],
  ],
  [
    'pathless-layouts',
    [
      '_auth.login.tsx',
      '_auth.register.tsx',
      '_auth.tsx',
      '_index.tsx',
      'concerts.$city.tsx',
      'concerts.tsx',
    ],
    [
      ['/', [R('_index.tsx')]],
      ['/login', [R('_auth.tsx'), R('_auth.login.tsx')]],
      ['/register', [R('_auth.tsx'), R('_auth.register.tsx')]],
      ['/concerts', [R('concerts.tsx')]],
      [
        '/concerts/salt-lake-city',
        [R('concerts.tsx'), R('concerts.$city.tsx')],
      ],
    ],
  ],
  [
    'optional-segments',
    ['($lang)._index.tsx', '($lang).$productId.tsx', '($lang).categories.tsx'],
    [
      ['/', [R('($lang)._index.tsx')]],
      ['/categories', [R('($lang).categories.tsx')]],
      ['/en/categories', [R('($lang).categories.tsx')], { lang: 'en' }],
      ['/fr/categories', [R('($lang).categories.tsx')], { lang: 'fr' }],
      // The doc's note: optional segments match eagerly, so this is /:lang.
      [
        '/american-flag-speedo',
        [R('($lang)._index.tsx')],
        { lang: 'american-flag-speedo' },
      ],
      [
        '/en/american-flag-speedo',
        [R('($lang).$productId.tsx')],
        { lang: 'en', productId: 'american-flag-speedo' },
      ],
      [
        '/fr/american-flag-speedo',
        [R('($lang).$productId.tsx')],
        { lang: 'fr', productId: 'american-flag-speedo' },
      ],
    ],
  ],
  [
    'splat-routes',
    ['_index.tsx', '$.tsx', 'about.tsx', 'files.$.tsx'],
    [
      ['/', [R('_index.tsx')]],
      ['/about', [R('about.tsx')]],
      ['/beef/and/cheese', [R('$.tsx')], { '*': 'beef/and/cheese' }],
      ['/files', [R('files.$.tsx')]],
      [
        '/files/talks/react-conf_old.pdf',
        [R('files.$.tsx')],
        { '*': 'talks/react-conf_old.pdf' },
      ],
      [
        '/files/talks/react-conf_final.pdf',
        [R('files.$.tsx')],
        { '*': 'talks/react-conf_final.pdf' },
      ],
      [
        '/files/talks/react-conf-FINAL-MAY_2024.pdf',
        [R('files.$.tsx')],
        { '*': 'talks/react-conf-FINAL-MAY_2024.pdf' },
      ],
    ],
  ],
  [
    'catch-all',
    ['_index.tsx', 'about.tsx', '$.tsx'],
    [
      ['/', [R('_index.tsx')]],
      ['/about', [R('about.tsx')]],
      ['/any-invalid-path-will-match', [R('$.tsx')]],
    ],
  ],
  // Two escaping apps: sitemap[.]xml.tsx and [sitemap.xml].tsx are the same URL.
  [
    'escaping',
    [
      '_index.tsx',
      'sitemap[.]xml.tsx',
      'weird-url.[_index].tsx',
      'dolla-bills-[$].tsx',
      '[[so-weird]].tsx',
      'reports.$id[.pdf].ts',
    ],
    [
      ['/sitemap.xml', [R('sitemap[.]xml.tsx')]],
      ['/weird-url/_index', [R('weird-url.[_index].tsx')]],
      ['/dolla-bills-$', [R('dolla-bills-[$].tsx')]],
      ['/[so-weird]', [R('[[so-weird]].tsx')]],
      ['/reports/123.pdf', [R('reports.$id[.pdf].ts')], { id: '123' }],
    ],
  ],
  [
    'escaping-2',
    ['_index.tsx', '[sitemap.xml].tsx'],
    [['/sitemap.xml', [R('[sitemap.xml].tsx')]]],
  ],
  [
    'folders',
    [
      '_landing._index/route.tsx',
      '_landing._index/scroll-experience.tsx',
      '_landing.about/employee-profile-card.tsx',
      '_landing.about/get-employee-data.server.ts',
      '_landing.about/route.tsx',
      '_landing.about/team-photo.jpg',
      '_landing/footer.tsx',
      '_landing/header.tsx',
      '_landing/route.tsx',
      'app._index/route.tsx',
      'app._index/stats.tsx',
      'app.projects/get-projects.server.ts',
      'app.projects/project-buttons.tsx',
      'app.projects/project-card.tsx',
      'app.projects/route.tsx',
      'app/footer.tsx',
      'app/primary-nav.tsx',
      'app/route.tsx',
      'app_.projects.$id.roadmap/chart.tsx',
      'app_.projects.$id.roadmap/route.tsx',
      'app_.projects.$id.roadmap/update-timeline.server.ts',
      'contact-us.tsx',
    ],
    [
      ['/', [R('_landing/route.tsx'), R('_landing._index/route.tsx')]],
      ['/about', [R('_landing/route.tsx'), R('_landing.about/route.tsx')]],
      ['/app', [R('app/route.tsx'), R('app._index/route.tsx')]],
      ['/app/projects', [R('app/route.tsx'), R('app.projects/route.tsx')]],
      [
        '/app/projects/7/roadmap',
        [R('app_.projects.$id.roadmap/route.tsx')],
        { id: '7' },
      ],
      ['/contact-us', [R('contact-us.tsx')]],
    ],
    [
      // Only the route modules are routes (the doc: "all other modules in the
      // folder will not become routes").
      'root',
      'routes/_landing',
      'routes/_landing._index',
      'routes/_landing.about',
      'routes/app',
      'routes/app._index',
      'routes/app.projects',
      'routes/app_.projects.$id.roadmap',
      'routes/contact-us',
    ],
  ],
];

// A module whose page shows its file, its params and its <Outlet />.
const routeModule = file => `import { h, mount } from 'lithent';
import { Outlet } from '@lithent/router';

export default mount((_renew, props: { params: Record<string, string> }) => () =>
  h('div', { 'data-route': ${JSON.stringify(file)}, 'data-params': JSON.stringify(props.params) }, h(Outlet, {}))
);
`;

const root = urls => `import { mount } from 'lithent';
import { Link, Outlet, isRouteErrorResponse } from '@lithent/router';
import type { RouteErrorBoundaryProps } from '@lithent/router';

const urls: string[] = ${JSON.stringify(urls)};

export const Layout = mount((_renew, _props, children) => () => (
  <html lang="en">
    <head>
      <meta charset="UTF-8" />
      <title>flat routes</title>
    </head>
    <body>
      <nav>{urls.map(url => <Link to={url}>{url}</Link>)}</nav>
      <main data-route="root">{children}</main>
    </body>
  </html>
));

export default mount(() => () => <Outlet />);

export const ErrorBoundary = mount<RouteErrorBoundaryProps>((_renew, props) => () => (
  <p id="error">{isRouteErrorResponse(props.error) ? String(props.error.status) : 'error'}</p>
));
`;

const viteConfig = mdx => `import { resolve } from 'path';
import { defineConfig } from 'vite';
import lithentVitePlugin from '@lithent/lithent-vite';
import lithentRouter from '@lithent/router/vite';
${mdx ? "import lithentMdx from '@lithent/lithent-mdx';\n" : ''}
export default defineConfig({
  plugins: [lithentRouter(), ${mdx ? 'lithentMdx(), ' : ''}lithentVitePlugin()],
  build: {
    outDir: 'dist/client',
    manifest: true,
    rolldownOptions: { input: resolve(import.meta.dirname, 'src/entry.client.tsx') },
  },
});
`;

const makeApp = (
  name,
  files,
  urls,
  { routesTs, extra = {}, mdx = false } = {}
) => {
  const dir = `${M}/flat/${name}`;
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(`${dir}/src/routes`, { recursive: true });
  fs.symlinkSync(`${app}/node_modules`, `${dir}/node_modules`);
  fs.writeFileSync(
    `${dir}/package.json`,
    '{ "type": "module", "private": true }\n'
  );
  fs.copyFileSync(`${app}/server.js`, `${dir}/server.js`);
  for (const f of ['entry.client.tsx', 'entry.server.tsx', 'vite-env.d.ts'])
    fs.copyFileSync(`${app}/src/${f}`, `${dir}/src/${f}`);
  fs.writeFileSync(`${dir}/vite.config.js`, viteConfig(mdx));
  fs.writeFileSync(`${dir}/src/root.tsx`, root(urls));
  fs.writeFileSync(
    `${dir}/src/routes.ts`,
    routesTs ||
      "import { flatRoutes } from '@lithent/router/fs-routes';\n\nexport default flatRoutes();\n"
  );
  for (const file of files) {
    const path = `${dir}/src/routes/${file}`;
    fs.mkdirSync(require('path').dirname(path), { recursive: true });
    const isRouteModule = !file.includes('/') || file.endsWith('/route.tsx');
    if (file.endsWith('.jpg'))
      fs.writeFileSync(path, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    else if (isRouteModule) fs.writeFileSync(path, routeModule(R(file)));
    // Not routes: modules beside a folder's route.tsx, with no default export.
    else
      fs.writeFileSync(
        path,
        `export const helper = ${JSON.stringify(file)};\n`
      );
  }
  for (const [file, text] of Object.entries(extra)) {
    fs.mkdirSync(require('path').dirname(`${dir}/src/${file}`), {
      recursive: true,
    });
    fs.writeFileSync(`${dir}/src/${file}`, text);
  }
  const build = spawnSync(
    'vite build && vite build --ssr src/entry.server.tsx --outDir dist/server',
    {
      cwd: dir,
      shell: true,
      encoding: 'utf8',
      env: {
        ...process.env,
        PATH: `${app}/node_modules/.bin:${process.env.PATH}`,
      },
    }
  );
  fs.writeFileSync(`${dir}.build.log`, build.stdout + build.stderr);
  return { dir, ok: build.status === 0 };
};

const chainOf = page =>
  page.evaluate(() => ({
    chain: [...document.querySelectorAll('[data-route]')].map(el =>
      el.getAttribute('data-route')
    ),
    params: document
      .querySelector('[data-route]:not(:has([data-route]))')
      ?.getAttribute('data-params'),
    error: document.querySelector('#error')?.textContent || null,
  }));

const sameParams = (got, want) =>
  !want || JSON.stringify(JSON.parse(got || '{}')) === JSON.stringify(want);

const runScenario = async (browser, name, files, table, ids, options, port) => {
  const urls = table.map(([url]) => url);
  const { dir, ok } = makeApp(name, files, urls, options);
  check('M-6', `[${name}] builds`, ok, ok ? '' : `see ${dir}.build.log`);
  if (!ok) return;
  if (ids) {
    const manifest = JSON.parse(
      fs.readFileSync(`${dir}/dist/client/lithent-router-manifest.json`, 'utf8')
    );
    const got = Object.keys(manifest).sort();
    check(
      'M-6',
      `[${name}] only the route modules are routes`,
      JSON.stringify(got) === JSON.stringify([...ids].sort()),
      got.join(', ')
    );
  }
  const server = await startServer(dir, { port });
  try {
    const base = `http://localhost:${port}`;
    const request = (await browser.newContext()).request;
    const failures = [];
    // SSR: every URL answers 200 with the table's chain.
    for (const [url, chain, params] of table) {
      const res = await request.get(base + url);
      const html = await res.text();
      const got = [...html.matchAll(/data-route="([^"]*)"/g)].map(m =>
        m[1].replace(/&#36;|&amp;/g, s => (s === '&#36;' ? '$' : '&'))
      );
      const want = ['root', ...chain];
      if (res.status() !== 200 || JSON.stringify(got) !== JSON.stringify(want))
        failures.push(`SSR ${url}: ${res.status()} ${got.join(' > ')}`);
    }
    check(
      'M-6',
      `[${name}] SSR: every URL of the table opens with its routes`,
      !failures.length,
      failures.join(' | ')
    );

    // Browser: a hydrated first load of each URL, then client navigation.
    const page = await browser.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(String(e)));
    const navFailures = [];
    for (const [url, chain, params] of table) {
      await page.goto(base + url);
      await page.waitForLoadState('networkidle');
      const got = await chainOf(page);
      if (
        JSON.stringify(got.chain) !== JSON.stringify(['root', ...chain]) ||
        !sameParams(got.params, params)
      )
        failures.push(
          `load ${url}: ${got.chain.join(' > ')} ${got.params} ${got.error || ''}`
        );
    }
    // Client navigation through the links, in reverse table order.
    await page.goto(base + table[0][0]);
    await page.waitForLoadState('networkidle');
    for (const [url, chain, params] of [...table].reverse()) {
      await page.evaluate(
        url =>
          [...document.querySelectorAll('nav a')]
            .find(a => a.textContent === url)
            .click(),
        url
      );
      try {
        await page.waitForFunction(
          want =>
            JSON.stringify(
              [...document.querySelectorAll('[data-route]')].map(el =>
                el.getAttribute('data-route')
              )
            ) === want,
          JSON.stringify(['root', ...chain]),
          { timeout: 3000 }
        );
        const got = await chainOf(page);
        const path = await page.evaluate(() => decodeURI(location.pathname));
        if (!sameParams(got.params, params) || path !== url)
          navFailures.push(`nav ${url}: ${path} ${got.params}`);
      } catch {
        const got = await chainOf(page);
        navFailures.push(
          `nav ${url}: ${got.chain.join(' > ')} ${got.error || ''}`
        );
      }
    }
    check(
      'M-6',
      `[${name}] browser: each URL hydrates with the same routes and params`,
      !failures.length,
      failures.join(' | ')
    );
    check(
      'M-6',
      `[${name}] browser: client navigation reaches every URL`,
      !navFailures.length,
      navFailures.join(' | ')
    );
    check(
      'M-6',
      `[${name}] no page errors`,
      !errors.length,
      errors.join(' | ')
    );
    await page.close();
  } finally {
    await stopServer(server);
  }
};

(async () => {
  const browser = await chromium.launch();
  let port = 43400;
  for (const [name, files, table, ids] of scenarios) {
    await runScenario(browser, name, files, table, ids, {}, port++);
  }

  // The router docs' mix: folder convention + flatRoutes(pages) + route().
  const featureExample = fs.readFileSync(
    `${repo}/packages/router/examples/feature-routes.ts`,
    'utf8'
  );
  const mixedRoutes = `import { fileURLToPath } from 'node:url';
import { flatRoutes } from '@lithent/router/fs-routes';
import { route } from '@lithent/router/routes';
import { featureRoutes } from './feature-routes';

const app = fileURLToPath(new URL('.', import.meta.url));

export default [
  ...featureRoutes(app),
  ...(await flatRoutes({ rootDirectory: 'pages' })),
  route('legal', 'legal.mdx'),
];
`;
  const page = file => routeModule(file);
  await runScenario(
    browser,
    'mixed',
    [],
    [
      ['/', ['features/page.tsx']],
      ['/blog', ['features/blog/page.tsx']],
      ['/blog/hello', ['features/blog/[slug]/page.tsx'], { slug: 'hello' }],
      [
        '/account/settings',
        ['features/account/layout.tsx', 'features/account/settings/page.tsx'],
      ],
      ['/about', ['pages/about.tsx']],
      [
        '/concerts/seoul',
        ['pages/concerts.tsx', 'pages/concerts.$city.tsx'],
        { city: 'seoul' },
      ],
      ['/legal', ['legal.mdx']],
    ],
    null,
    {
      mdx: true,
      routesTs: mixedRoutes,
      extra: {
        'feature-routes.ts': featureExample,
        'features/page.tsx': page('features/page.tsx'),
        'features/blog/page.tsx': page('features/blog/page.tsx'),
        'features/blog/[slug]/page.tsx': page('features/blog/[slug]/page.tsx'),
        'features/account/layout.tsx': page('features/account/layout.tsx'),
        'features/account/settings/page.tsx': page(
          'features/account/settings/page.tsx'
        ),
        'pages/about.tsx': page('pages/about.tsx'),
        'pages/concerts.tsx': page('pages/concerts.tsx'),
        'pages/concerts.$city.tsx': page('pages/concerts.$city.tsx'),
        'legal.mdx': '<div data-route="legal.mdx">\n\n# Legal\n\n</div>\n',
      },
    },
    port++
  );

  await browser.close();
  summary();
})().catch(e => {
  console.error(e);
  process.exit(1);
});
