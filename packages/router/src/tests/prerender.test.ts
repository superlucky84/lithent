// @vitest-environment node
import { afterAll, describe, expect, it, vi } from 'vitest';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { build } from 'vite';
import { h, mount } from 'lithent';
import { index, layout, route } from '../routes';
import lithentRouter, { collectStaticPaths, prerenderRoutes } from '../vite';
import type { RouteObject } from '../router';
import { Outlet } from '../components';

const tempDirs: string[] = [];
const makeTemp = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
};

afterAll(() => {
  for (const dir of tempDirs) {
    rmSync(dir, { recursive: true, force: true });
  }
});

describe('SSG prerendering (#163)', () => {
  it('collectStaticPaths collects static index/leaf routes and skips dynamic & splat branches', () => {
    const entries = [
      index('routes/home.tsx'),
      route('about', 'routes/about.tsx'),
      layout('routes/docs-layout.tsx', [
        route('docs', 'routes/docs.tsx', [
          index('routes/docs-index.tsx'),
          route('intro', 'routes/docs-intro.tsx'),
          route(':slug', 'routes/docs-slug.tsx'),
        ]),
      ]),
      route('posts/:id', 'routes/post.tsx', [
        route('comments', 'routes/comments.tsx'),
      ]),
      route('en?/guide', 'routes/guide.tsx'),
      route(':lang?/pricing', 'routes/pricing.tsx'),
      route('*', 'routes/not-found.tsx'),
    ];

    expect(collectStaticPaths(entries)).toEqual([
      '/',
      '/about',
      '/docs',
      '/docs/intro',
      '/en/guide',
      '/guide',
      '/pricing',
    ]);
  });

  it('cancels a skipped resource stream without writing page files', async () => {
    const cancel = vi.fn();
    const outDir = makeTemp('lithent-prerender-resource-');
    const result = await prerenderRoutes({
      routes: [
        {
          path: '/file',
          loader: () => new Response(new ReadableStream({ cancel })),
        },
      ],
      outDir,
      paths: ['/file'],
    });
    expect(result.paths).toEqual([]);
    expect(result.files).toEqual([]);
    expect(existsSync(join(outDir, 'file'))).toBe(false);
    expect(cancel).toHaveBeenCalledOnce();
  });

  it('prerenders root Layout full documents and custom render hooks via prerenderRoutes()', async () => {
    const outDir = makeTemp('lithent-prerender-api-');
    const routes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        Layout: mount(
          (_renew, _props, children) => () =>
            h(
              'html',
              { lang: 'en' },
              h('head', {}, h('title', {}, 'SSG App')),
              h('body', {}, ...children)
            )
        ),
        Component: mount(() => () => h(Outlet, {})),
        children: [
          {
            id: 'home',
            index: true,
            loader: () => ({ title: 'Home Page' }),
            Component: mount<{ loaderData: { title: string } }>(
              () => p => h('h1', {}, p.loaderData.title)
            ),
          },
          {
            id: 'post',
            path: 'posts/:slug',
            loader: ({ params }) => ({ slug: params.slug }),
            Component: mount<{ loaderData: { slug: string } }>(
              () => p => h('article', {}, 'Post: ', p.loaderData.slug)
            ),
          },
        ],
      },
    ];

    const res = await prerenderRoutes({
      routes,
      outDir,
      paths: ['/', '/posts/hello-world'],
    });

    expect(res.paths).toEqual(['/', '/posts/hello-world']);
    expect(res.files).toEqual(['index.html', 'posts/hello-world/index.html']);

    const homeHtml = readFileSync(join(outDir, 'index.html'), 'utf8');
    expect(homeHtml.startsWith('<!doctype html><html')).toBe(true);
    expect(homeHtml).toContain('<h1>Home Page</h1>');
    expect(homeHtml).toContain('window.__lithentRouterState=');
    expect(homeHtml).toContain('"Home Page"');

    const postHtml = readFileSync(
      join(outDir, 'posts/hello-world/index.html'),
      'utf8'
    );
    expect(postHtml).toContain('<article>Post: hello-world</article>');

    const postData = JSON.parse(
      readFileSync(join(outDir, 'posts/hello-world/index.data.json'), 'utf8')
    );
    expect(postData.loaderData.post).toEqual({ slug: 'hello-world' });

    // Custom render hook + emitData: false
    const customDir = makeTemp('lithent-prerender-custom-');
    await prerenderRoutes({
      routes,
      outDir: customDir,
      paths: ['/posts/custom'],
      emitData: false,
      render: ({ path, bodyHtml }) => `<!--${path}-->${bodyHtml}`,
    });
    expect(
      readFileSync(join(customDir, 'posts/custom/index.html'), 'utf8')
    ).toContain('<!--/posts/custom-->');
    expect(existsSync(join(customDir, 'posts/custom/index.data.json'))).toBe(
      false
    );
  });

  it('guards outDir against path traversal, preserves $-patterns in HTML/JSON, and supports basename', async () => {
    const baseDir = makeTemp('lithent-prerender-edge-');
    const outDir = join(baseDir, 'dist');

    const routes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        Component: mount(() => () => h('main', {}, h(Outlet, {}))),
        children: [
          {
            id: 'home',
            index: true,
            loader: () => ({ price: "$10 & $20 ($& $' $$)" }),
            Component: mount<{ loaderData: { price: string } }>(
              () => p => h('p', {}, `Price: ${p.loaderData.price}`)
            ),
          },
          {
            id: 'about',
            path: 'about',
            loader: () => ({ copy: 'Under basename' }),
            Component: mount<{ loaderData: { copy: string } }>(
              () => p => h('h2', {}, p.loaderData.copy)
            ),
          },
        ],
      },
    ];

    // C-1: reject traversal, backslashes, and query/hash paths
    for (const badPath of [
      '/../escaped',
      '../../pwned',
      '/foo\\bar',
      '/about?tab=1',
      '/about#sec',
    ]) {
      await expect(
        prerenderRoutes({ routes, outDir, paths: [badPath] })
      ).rejects.toThrow(/Invalid prerender path/);
    }
    expect(existsSync(join(baseDir, 'escaped'))).toBe(false);

    // C-2 + C-4: template injection with $-patterns + non-root basename
    const template =
      '<!doctype html><html><body><div id="root"></div></body></html>';
    const res = await prerenderRoutes({
      routes,
      outDir,
      paths: ['/', '/about'],
      basename: '/docs',
      template,
    });
    expect(res.files).toEqual(['index.html', 'about/index.html']);

    const homeHtml = readFileSync(join(outDir, 'index.html'), 'utf8');
    expect(homeHtml).toContain(
      '<div id="root"><main><p>Price: $10 &amp; $20 ($&amp; $\' $$)</p></main></div>'
    );
    const match = homeHtml.match(
      /<script>window\.__lithentRouterState=(.*);<\/script>/
    );
    expect(match).not.toBeNull();
    const hydrated = JSON.parse(match![1]);
    expect(hydrated.loaderData.home).toEqual({
      price: "$10 & $20 ($& $' $$)",
    });

    const aboutHtml = readFileSync(join(outDir, 'about/index.html'), 'utf8');
    expect(aboutHtml).toContain('<h2>Under basename</h2>');
    expect(aboutHtml).not.toContain('404');

    // DC-41: Layout rendering <Scripts /> does not receive a duplicate hydration script
    const { Scripts } = await import('../index');
    const scriptsDir = makeTemp('lithent-prerender-scripts-');
    await prerenderRoutes({
      routes: [
        {
          id: 'root',
          path: '/',
          Layout: mount(
            (_renew, _props, children) => () =>
              h(
                'html',
                {},
                h('head', {}),
                h('body', {}, ...children, h(Scripts, { entry: '/app.js' }))
              )
          ),
          loader: () => ({ ready: true }),
          Component: mount(() => () => h('h1', {}, 'With Scripts')),
        },
      ],
      outDir: scriptsDir,
      paths: ['/'],
    });
    const scriptsHtml = readFileSync(join(scriptsDir, 'index.html'), 'utf8');
    expect(scriptsHtml.match(/window\.__lithentRouterState=/g)?.length).toBe(1);
    expect(scriptsHtml).toContain(
      '<script type="module" src="/app.js"></script>'
    );

    // S-1: Custom globalName on <Scripts /> is also deduplicated in SSG
    const customGlobalDir = makeTemp('lithent-prerender-custom-global-');
    await prerenderRoutes({
      routes: [
        {
          id: 'root',
          path: '/',
          Layout: mount(
            (_renew, _props, children) => () =>
              h(
                'html',
                {},
                h('head', {}),
                h(
                  'body',
                  {},
                  ...children,
                  h(Scripts, { globalName: 'customState' })
                )
              )
          ),
          loader: () => ({ ok: 1 }),
          Component: mount(() => () => h('h1', {}, 'Custom Global')),
        },
      ],
      outDir: customGlobalDir,
      paths: ['/'],
    });
    const customGlobalHtml = readFileSync(
      join(customGlobalDir, 'index.html'),
      'utf8'
    );
    expect(customGlobalHtml).toContain('window["customState"]=');
    expect(customGlobalHtml).not.toContain('window.__lithentRouterState=');
  });

  it('integrates with Vite production build for prerender: true and async dynamic path lists', async () => {
    const dir = makeTemp('lithent-vite-ssg-');
    const write = (rel: string, content: string) => {
      const full = join(dir, rel);
      mkdirSync(join(full, '..'), { recursive: true });
      writeFileSync(full, content);
    };

    const repoRoot = resolve(__dirname, '../../../..');
    const lithentCore =
      process.env.LITHENT_CORE === 'concurrent'
        ? resolve(repoRoot, 'lithentConcurrent/dist/lithentConcurrent.mjs')
        : resolve(repoRoot, 'dist/lithent.mjs');
    const alias = [
      { find: /^lithent$/, replacement: lithentCore },
      {
        find: /^lithent\/ssr$/,
        replacement: resolve(repoRoot, 'ssr/dist/lithentSsr.mjs'),
      },
      {
        find: /^lithent\/helper$/,
        replacement: resolve(repoRoot, 'helper/dist/lithentHelper.mjs'),
      },
      {
        find: /^@lithent\/router\/routes$/,
        replacement: resolve(__dirname, '../routes.ts'),
      },
      {
        find: /^@lithent\/router\/server$/,
        replacement: resolve(__dirname, '../server.tsx'),
      },
      {
        find: /^@lithent\/router$/,
        replacement: resolve(__dirname, '../index.ts'),
      },
    ];

    write(
      'index.html',
      '<!doctype html><html><head><title>App</title></head><body><div id="root"></div><script type="module" src="/src/main.ts"></script></body></html>'
    );
    write('src/main.ts', 'export const boot = true;\n');
    write(
      'src/root.ts',
      `import { h, mount } from 'lithent';
import { Outlet } from '@lithent/router';
export default mount(() => () => h('main', {}, h(Outlet, {})));
`
    );
    write(
      'src/home.ts',
      `import { h, mount } from 'lithent';
export const loader = () => ({ heading: 'Welcome Static' });
export default mount(() => p => h('h1', {}, p.loaderData.heading));
`
    );
    write(
      'src/about.ts',
      `import { h, mount } from 'lithent';
export const loader = () => ({ copy: 'About Lithent' });
export default mount(() => p => h('p', {}, p.loaderData.copy));
`
    );
    write(
      'src/post.ts',
      `import { h, mount } from 'lithent';
export const loader = ({ params }) => ({ slug: params.slug });
export default mount(() => p => h('article', {}, 'Slug: ' + p.loaderData.slug));
`
    );
    write(
      'src/routes.ts',
      `import { index, route } from '@lithent/router/routes';
export default [
  index('home.ts'),
  route('about', 'about.ts'),
  route('posts/:slug', 'post.ts'),
];
`
    );

    const oxc = {
      jsx: {
        runtime: 'classic' as const,
        development: false,
        pragma: 'h',
        pragmaFrag: 'Fragment',
      },
    };

    // 1. prerender: true auto-collects static paths ('/' and '/about')
    await build({
      root: dir,
      configFile: false,
      logLevel: 'silent',
      oxc,
      resolve: { alias },
      build: { outDir: 'dist-auto', emptyOutDir: true },
      plugins: [lithentRouter({ typegen: false, prerender: true })],
    });

    const autoHome = readFileSync(join(dir, 'dist-auto/index.html'), 'utf8');
    expect(autoHome).toContain(
      '<div id="root"><main><h1>Welcome Static</h1></main></div>'
    );
    expect(autoHome).toContain('window.__lithentRouterState=');

    const autoAbout = readFileSync(
      join(dir, 'dist-auto/about/index.html'),
      'utf8'
    );
    expect(autoAbout).toContain('<p>About Lithent</p>');
    expect(existsSync(join(dir, 'dist-auto/about/index.data.json'))).toBe(true);
    expect(existsSync(join(dir, 'dist-auto/posts'))).toBe(false);

    // 2. Async prerender function includes dynamic paths
    await build({
      root: dir,
      configFile: false,
      logLevel: 'silent',
      oxc,
      resolve: { alias },
      build: { outDir: 'dist-dynamic', emptyOutDir: true },
      plugins: [
        lithentRouter({
          typegen: false,
          prerender: async () => ['/', '/posts/first', '/posts/second'],
        }),
      ],
    });

    expect(
      readFileSync(join(dir, 'dist-dynamic/posts/first/index.html'), 'utf8')
    ).toContain('<article>Slug: first</article>');
    expect(
      readFileSync(join(dir, 'dist-dynamic/posts/second/index.html'), 'utf8')
    ).toContain('<article>Slug: second</article>');
    const firstData = JSON.parse(
      readFileSync(
        join(dir, 'dist-dynamic/posts/first/index.data.json'),
        'utf8'
      )
    );
    expect(firstData.loaderData.post).toEqual({ slug: 'first' });

    // 3. A build that fails leaves the pages of the last one alone.
    write('src/main.ts', `import './note.server';`);
    write('src/note.server.ts', `export const note = 'server';`);
    await expect(
      build({
        root: dir,
        configFile: false,
        logLevel: 'silent',
        oxc,
        resolve: { alias },
        build: { outDir: 'dist-failed' },
        plugins: [lithentRouter({ typegen: false, prerender: true })],
      })
    ).rejects.toThrow('Server-only module in browser code: src/note.server.ts');
    expect(existsSync(join(dir, 'dist-failed'))).toBe(false);
  }, 30_000);
});
