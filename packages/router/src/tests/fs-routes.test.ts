// @vitest-environment node
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { flatRoutesFromFiles } from '../flat-routes';
import { flatRoutes } from '../fs-routes';
import { matchRoutes } from '../match';
import type { RouteConfigEntry } from '../routes';

type Flat = Record<
  string,
  { file: string; path?: string; index?: true; parent: string }
>;

/** The tree as id → { file, path, index, parent }: order-free comparison. */
const flatten = (
  entries: RouteConfigEntry[],
  parent = 'root',
  out: Flat = {}
): Flat => {
  for (const { id, file, path, index, children } of entries) {
    out[id!] = {
      file,
      parent,
      ...(path !== undefined && { path }),
      ...(index && { index }),
    };
    if (children) flatten(children, id, out);
  }
  return out;
};

const quiet = () => {
  const warnings: string[] = [];
  return { warnings, warn: (message: string) => warnings.push(message) };
};

describe('flatRoutes rules (React Router flat routes, DESIGN §11)', () => {
  // Every row of the DESIGN §11 table.
  const files = [
    'routes/_index.tsx',
    'routes/about.tsx',
    'routes/concerts.tsx',
    'routes/concerts._index.tsx',
    'routes/concerts.$city.tsx',
    'routes/concerts_.mine.tsx',
    'routes/_auth.tsx',
    'routes/_auth.login.tsx',
    'routes/($lang).about.tsx',
    'routes/files.$.tsx',
    'routes/sitemap[.]xml.tsx',
    'routes/concerts.trending/route.tsx',
    'routes/concerts.trending/card.tsx',
    'routes/concerts.trending/route.test.tsx',
  ];
  const config = flatRoutesFromFiles(files);

  it('turns file names into nested routes, as the table says', () => {
    expect(flatten(config)).toEqual({
      'routes/_index': {
        file: 'routes/_index.tsx',
        index: true,
        parent: 'root',
      },
      'routes/about': {
        file: 'routes/about.tsx',
        path: 'about',
        parent: 'root',
      },
      'routes/concerts': {
        file: 'routes/concerts.tsx',
        path: 'concerts',
        parent: 'root',
      },
      'routes/concerts._index': {
        file: 'routes/concerts._index.tsx',
        index: true,
        parent: 'routes/concerts',
      },
      'routes/concerts.$city': {
        file: 'routes/concerts.$city.tsx',
        path: ':city',
        parent: 'routes/concerts',
      },
      // A folder is one route: its `route` module. Other files are not routes.
      'routes/concerts.trending': {
        file: 'routes/concerts.trending/route.tsx',
        path: 'trending',
        parent: 'routes/concerts',
      },
      // A trailing `_` leaves the `concerts` layout.
      'routes/concerts_.mine': {
        file: 'routes/concerts_.mine.tsx',
        path: 'concerts/mine',
        parent: 'root',
      },
      'routes/_auth': { file: 'routes/_auth.tsx', parent: 'root' },
      'routes/_auth.login': {
        file: 'routes/_auth.login.tsx',
        path: 'login',
        parent: 'routes/_auth',
      },
      'routes/($lang).about': {
        file: 'routes/($lang).about.tsx',
        path: ':lang?/about',
        parent: 'root',
      },
      'routes/files.$': {
        file: 'routes/files.$.tsx',
        path: 'files/*',
        parent: 'root',
      },
      'routes/sitemap[.]xml': {
        file: 'routes/sitemap[.]xml.tsx',
        path: 'sitemap.xml',
        parent: 'root',
      },
    });
  });

  it('gives paths the router matches the way React Router does', () => {
    const ids = (url: string) =>
      matchRoutes(config, url)?.map(match => match.route.id) ?? null;
    expect(ids('/')).toEqual(['routes/_index']);
    expect(ids('/concerts')).toEqual([
      'routes/concerts',
      'routes/concerts._index',
    ]);
    expect(ids('/concerts/berlin')).toEqual([
      'routes/concerts',
      'routes/concerts.$city',
    ]);
    expect(ids('/concerts/trending')).toEqual([
      'routes/concerts',
      'routes/concerts.trending',
    ]);
    expect(ids('/concerts/mine')).toEqual(['routes/concerts_.mine']);
    expect(ids('/login')).toEqual(['routes/_auth', 'routes/_auth.login']);
    // `about` and the optional `:lang?/about` score the same for /about; the
    // earlier route wins, and flatRoutes lists longer ids first — as in
    // React Router.
    expect(ids('/about')).toEqual(['routes/($lang).about']);
    expect(ids('/en/about')).toEqual(['routes/($lang).about']);
    expect(matchRoutes(config, '/files/a/b')![0].params).toEqual({
      '*': 'a/b',
    });
    expect(ids('/sitemap.xml')).toEqual(['routes/sitemap[.]xml']);
  });

  it('nests every level under the longest route id it starts with', () => {
    expect(
      flatten(
        flatRoutesFromFiles([
          'routes/app.tsx',
          'routes/app.projects.tsx',
          'routes/app.projects.$id.tsx',
          'routes/app.projects.$id.edit.tsx',
          'routes/app.projects_.new.tsx',
          'routes/app._layout.tsx',
          'routes/app._layout.settings.tsx',
        ])
      )
    ).toEqual({
      'routes/app': { file: 'routes/app.tsx', path: 'app', parent: 'root' },
      'routes/app.projects': {
        file: 'routes/app.projects.tsx',
        path: 'projects',
        parent: 'routes/app',
      },
      'routes/app.projects.$id': {
        file: 'routes/app.projects.$id.tsx',
        path: ':id',
        parent: 'routes/app.projects',
      },
      'routes/app.projects.$id.edit': {
        file: 'routes/app.projects.$id.edit.tsx',
        path: 'edit',
        parent: 'routes/app.projects.$id',
      },
      'routes/app.projects_.new': {
        file: 'routes/app.projects_.new.tsx',
        path: 'projects/new',
        parent: 'routes/app',
      },
      'routes/app._layout': {
        file: 'routes/app._layout.tsx',
        parent: 'routes/app',
      },
      'routes/app._layout.settings': {
        file: 'routes/app._layout.settings.tsx',
        path: 'settings',
        parent: 'routes/app._layout',
      },
    });
  });

  it('escapes and optional segments: [ ] keeps . $ _ ( literal', () => {
    expect(
      flatten(
        flatRoutesFromFiles([
          'routes/[_]private.tsx',
          'routes/a[.]b.$c.tsx',
          'routes/price[$].tsx',
          'routes/(en).docs.tsx',
          'routes/docs.($section).tsx',
          'routes/($lang).$.tsx',
          'routes/x[_].tsx',
        ])
      )
    ).toEqual({
      'routes/[_]private': {
        file: 'routes/[_]private.tsx',
        path: '_private',
        parent: 'root',
      },
      'routes/a[.]b.$c': {
        file: 'routes/a[.]b.$c.tsx',
        path: 'a.b/:c',
        parent: 'root',
      },
      'routes/price[$]': {
        file: 'routes/price[$].tsx',
        path: 'price$',
        parent: 'root',
      },
      'routes/(en).docs': {
        file: 'routes/(en).docs.tsx',
        path: 'en?/docs',
        parent: 'root',
      },
      'routes/docs.($section)': {
        file: 'routes/docs.($section).tsx',
        path: 'docs/:section?',
        parent: 'root',
      },
      'routes/($lang).$': {
        file: 'routes/($lang).$.tsx',
        path: ':lang?/*',
        parent: 'root',
      },
      'routes/x[_]': { file: 'routes/x[_].tsx', path: 'x_', parent: 'root' },
    });
    expect(() => flatRoutesFromFiles(['routes/[*].tsx'])).toThrow(
      'Route segment "[*]" for "[*]" cannot contain "*".'
    );
  });

  it('a folder uses its route module, else its index module; other files are not routes', () => {
    const { warnings, warn } = quiet();
    const routes = flatten(
      flatRoutesFromFiles(
        [
          'routes/a/index.tsx',
          'routes/a/helper.ts',
          'routes/b/route.ts',
          'routes/b/index.tsx',
          'routes/c/helper.ts',
          'routes/d/route.js',
          'routes/d/route.tsx',
        ],
        { warn }
      )
    );
    expect(routes).toEqual({
      'routes/a': { file: 'routes/a/index.tsx', path: 'a', parent: 'root' },
      'routes/b': { file: 'routes/b/route.ts', path: 'b', parent: 'root' },
      // `.js` comes first in React Router's lookup order.
      'routes/d': { file: 'routes/d/route.js', path: 'd', parent: 'root' },
    });
    expect(warnings).toHaveLength(1);
    expect(warnings[0]).toContain('routes/b/route.ts');
  });

  it('ignoredRouteFiles and dotfiles', () => {
    const files = [
      'routes/about.tsx',
      'routes/about.test.tsx',
      'routes/.DS_Store.tsx',
      'routes/.hidden/route.tsx',
    ];
    expect(Object.keys(flatten(flatRoutesFromFiles(files))).sort()).toEqual([
      'routes/about',
      'routes/about.test',
    ]);
    expect(
      Object.keys(
        flatten(
          flatRoutesFromFiles(files, { ignoredRouteFiles: ['**/*.test.*'] })
        )
      )
    ).toEqual(['routes/about']);
  });

  it('only route modules are routes: CSS, data and files without an extension are not (DC-22)', () => {
    const { warnings, warn } = quiet();
    const routes = flatten(
      flatRoutesFromFiles(
        [
          'routes/about.css',
          'routes/about.tsx',
          'routes/styles.css',
          'routes/data.json',
          'routes/LICENSE',
          'routes/guide.md',
          'routes/intro.mdx',
          'routes/legacy.js',
          'routes/old.jsx',
          'routes/util.ts',
        ],
        { warn }
      )
    );
    expect(Object.keys(routes).sort()).toEqual([
      'routes/about',
      'routes/guide',
      'routes/intro',
      'routes/legacy',
      'routes/old',
      'routes/util',
    ]);
    // In React Router `about.css` comes first and takes the id: an empty page.
    expect(routes['routes/about'].file).toBe('routes/about.tsx');
    expect(warnings).toEqual([]);
  });

  it('collisions: the first route keeps the id or the URL, and each is reported', () => {
    const { warnings, warn } = quiet();
    const routes = flatten(
      flatRoutesFromFiles(
        [
          'routes/about.tsx',
          'routes/about.jsx',
          'routes/team.tsx',
          'routes/_a.team.tsx',
          'routes/_a.tsx',
          'routes/x._b.tsx',
          'routes/x._c.tsx',
          'routes/x.tsx',
        ],
        { warn }
      )
    );
    expect(routes['routes/about'].file).toBe('routes/about.jsx');
    expect(routes['routes/_a.team']).toBeDefined();
    expect(routes['routes/team']).toBeUndefined();
    // Pathless siblings may share a URL: not a collision.
    expect(routes['routes/x._b']).toBeDefined();
    expect(routes['routes/x._c']).toBeDefined();
    expect(warnings).toHaveLength(2);
    expect(warnings[0]).toMatch(/^Route id collision: "routes\/about"/);
    expect(warnings[1]).toMatch(/^Route path collision: "\/team"/);
  });
});

describe('flatRoutes() on the file system', () => {
  const app = mkdtempSync(join(tmpdir(), 'lithent-flat-'));
  const write = (file: string) => {
    mkdirSync(join(app, file, '..'), { recursive: true });
    writeFileSync(join(app, file), '');
  };
  const key = '__lithentRouterAppDirectory';
  afterEach(() => {
    delete (globalThis as Record<string, unknown>)[key];
  });
  afterAll(() => rmSync(app, { recursive: true, force: true }));

  it('reads the app directory the Vite plugin sets, and rootDirectory under it', async () => {
    write('root.tsx');
    write('routes/_index.tsx');
    write('routes/blog.$slug/route.tsx');
    write('routes/blog.$slug/comments.tsx');
    write('pages/about.tsx');
    (globalThis as Record<string, unknown>)[key] = app;
    expect(flatten(await flatRoutes())).toEqual({
      'routes/_index': {
        file: 'routes/_index.tsx',
        index: true,
        parent: 'root',
      },
      'routes/blog.$slug': {
        file: 'routes/blog.$slug/route.tsx',
        path: 'blog/:slug',
        parent: 'root',
      },
    });
    expect(flatten(await flatRoutes({ rootDirectory: 'pages' }))).toEqual({
      'pages/about': { file: 'pages/about.tsx', path: 'about', parent: 'root' },
    });
    expect(await flatRoutes({ rootDirectory: 'missing' })).toEqual([]);
  });

  it('outside routes.ts run by the plugin, it says where it runs', async () => {
    await expect(flatRoutes()).rejects.toThrow(
      'flatRoutes() runs in routes.ts, loaded by the @lithent/router/vite plugin.'
    );
  });

  it('reports collisions on the console, as React Router does', async () => {
    write('routes/dup.tsx');
    write('routes/dup.jsx');
    (globalThis as Record<string, unknown>)[key] = app;
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      await flatRoutes();
      expect(error).toHaveBeenCalledTimes(1);
      expect(String(error.mock.calls[0][0])).toContain('routes/dup');
    } finally {
      error.mockRestore();
    }
  });
});
