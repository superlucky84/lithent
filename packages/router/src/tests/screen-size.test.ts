// @vitest-environment node
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';
import { brotliCompressSync } from 'node:zlib';
import { build, createBuilder, createLogger } from 'vite';
import type { InlineConfig, Manifest, Plugin } from 'vite';
import { describe, expect, it } from 'vitest';
import lithentRouter, { ROUTES_MODULE, screenSize } from '../vite';
import type { ScreenSizeOptions } from '../vite';
import { app } from './routes-app';
import type { Files } from './routes-app';

/**
 * The size limit of a screen (docs/ax-dx DC-6, DC-9, DC-10, #188), with real
 * builds: the sizes are those of the written files that Vite's own manifest
 * lists for a screen.
 */

/** Text that does not compress: 1,000 characters are about 750 bytes. */
const noise = (length: number, seed: number) => {
  let state = seed;
  let text = '';
  while (text.length < length) {
    state = (state * 48271) % 2147483647;
    text += state.toString(36);
  }
  return text.slice(0, length);
};
const module = (name: string, length: number, seed = name.length) =>
  `export const ${name} = () => '${noise(length, seed)}';`;
const page = (text: string, code = '') =>
  `${code} export default () => '${text}${noise(300, text.length)}';`;

const LIBRARY = {
  'node_modules/chart-kit/package.json':
    '{"name":"chart-kit","type":"module","main":"index.js","sideEffects":false}',
  'node_modules/chart-kit/index.js':
    "export { chart } from './chart.js'; export const other = 1;",
  'node_modules/chart-kit/chart.js': module('chart', 20000),
};
const ROUTER = {
  'node_modules/@lithent/router/index.js':
    'export const createBrowserRouter = routes => (globalThis.routes = routes);',
};
const useChart = "import { chart } from 'chart-kit'; globalThis.chart = chart;";

const PAGES: Files = {
  ...ROUTER,
  ...LIBRARY,
  'src/root.ts': page('root', "import './root.css';"),
  'src/root.css': `.root { content: '${noise(400, 5)}' }`,
  'src/pages/home.ts': page('home'),
  'src/pages/tasks.ts': page('tasks', "import '../shared';"),
  'src/pages/task.ts': page('task', "import '../shared'; import './task.css';"),
  'src/pages/task.css': `.task { content: '${noise(200, 6)}' }`,
  'src/shared.ts': `globalThis.shared = '${noise(900, 7)}';`,
};
/** One app, written in both ways. */
const APPS: Record<string, { files: Files; plugins: () => Plugin[] }> = {
  'routes.ts': {
    files: {
      ...PAGES,
      'src/main.ts': `import routes from '${ROUTES_MODULE}'; globalThis.routes = routes;`,
      'src/routes.ts': `export default [
        { index: true, file: 'pages/home.ts' },
        { path: 'tasks', file: 'pages/tasks.ts' },
        { path: 'tasks/:id', file: 'pages/task.ts' },
      ];`,
    },
    plugins: () => [lithentRouter({ typegen: false })],
  },
  'route objects': {
    files: {
      ...PAGES,
      'src/main.ts': `import { createBrowserRouter } from '@lithent/router';
        import Root from './root';
        createBrowserRouter([{ Component: Root, children: [
          { index: true, lazy: () => import('./pages/home') },
          { path: 'tasks', children: [
            { index: true, lazy: () => import('./pages/tasks') },
            { path: ':id', lazy: () => import('./pages/task') },
          ] },
        ] }]);`,
    },
    plugins: () => [],
  },
};
const objects = APPS['route objects'];
/** The entry of an app with one screen. */
const ONE = `import { createBrowserRouter } from '@lithent/router';
  createBrowserRouter([{ path: '/', lazy: () => import('./pages/task') }]);`;

/** Builds an app: what it prints, its files, or why it fails. */
const buildApp = async (
  { files, plugins }: { files: Files; plugins?: () => Plugin[] },
  options?: ScreenSizeOptions,
  { build: more, root: folder = '', ...config }: InlineConfig = {}
) => {
  const root = join(app(files).root, folder);
  const logs: string[] = [];
  const warnings: string[] = [];
  const log = (list: string[]) => (text: string) => void list.push(text);
  const inline: InlineConfig = {
    root,
    configFile: false,
    // Vite writes its steps past the logger.
    logLevel: 'silent',
    customLogger: {
      ...createLogger('silent'),
      info: log(logs),
      warn: log(warnings),
      warnOnce: log(warnings),
    },
    plugins: [...(plugins?.() || []), screenSize(options)],
    ...config,
    build: {
      manifest: true,
      rolldownOptions: { input: join(root, 'src/main.ts') },
      ...more,
    },
  };
  const error = await build(inline).then(
    () => null,
    // Vite colors the whole message on a CI server.
    ({ message }: Error) => stripVTControlCharacters(message)
  );
  const dist = join(root, 'dist');
  const read = (file: string) => readFileSync(join(dist, file));
  const report = logs.find(text => text.includes('[lithent-screen-size]'));
  const sizes = Object.fromEntries(
    [...(report || '').matchAll(/^ +([\d.]+) kB {2}(.+)$/gm)].map(
      ([, size, address]) => [address, Number(size)]
    )
  );

  /** The bytes of a screen, by the files that Vite's manifest names. */
  const bytesOf = (...modules: string[]) => {
    const manifest: Manifest = JSON.parse(`${read('.vite/manifest.json')}`);
    const found = new Set<string>();
    const add = (key: string) => {
      const { file, css = [], imports = [] } = manifest[key];
      if (found.has(file)) return;
      [file, ...css].forEach(name => found.add(name));
      imports.forEach(add);
    };
    ['src/main.ts', ...modules].forEach(add);
    const bytes = [...found].map(name => brotliCompressSync(read(name)).length);
    return bytes.reduce((a, b) => a + b, 0);
  };
  const sizeOf = (...modules: string[]) =>
    Math.ceil(bytesOf(...modules) / 10) / 100;
  /** The size of a screen of one chunk, by the files that an HTML names. */
  const sizeFrom = (html: string, page: string) => {
    const manifest: Manifest = JSON.parse(`${read('.vite/manifest.json')}`);
    const { file, css = [], imports = [] } = manifest[page];
    const found = new Set([
      ...[...`${read(html)}`.matchAll(/(?:src|href)="\/([^"]+)"/g)].map(
        ([, name]) => name
      ),
      ...[file, ...css, ...imports.map(key => manifest[key].file)],
    ]);
    const bytes = [...found].map(name => brotliCompressSync(read(name)).length);
    return Math.ceil(bytes.reduce((a, b) => a + b, 0) / 10) / 100;
  };
  return {
    root,
    dist,
    error,
    report,
    sizes,
    bytesOf,
    sizeOf,
    sizeFrom,
    warnings,
    inline,
  };
};

/** What the error lists for a screen: name and way of its largest parts. */
const partsIn = (error: string | null, address: string) => {
  const [, list] = messageOf(error).split(
    `parts of ${address}, each compressed alone:\n`
  );
  return list
    .split('\n\n')[0]
    .split('\n')
    .map(line => line.trim().split(/ {2,}/).slice(1));
};

/** The error as the plugin wrote it, without what the bundler puts around. */
const messageOf = (error: string | null) =>
  error!.slice(error!.indexOf('RolldownError: ') + 15).trimEnd();

describe.each(Object.keys(APPS))('screenSize() in an app with %s', name => {
  const { files, plugins } = APPS[name];
  /** The file of the layout, where it is a chunk of its own. */
  const start = name === 'routes.ts' ? ['src/root.ts'] : [];
  const PLACES: Record<string, Files> = {
    'no library': {},
    'a library in a page': {
      'src/pages/task.ts': page('task', useChart),
    },
    'a library in shared code': { 'src/shared.ts': useChart },
    'a library in the root': { 'src/root.ts': page('root', useChart) },
    'a library in the entry': {
      'src/main.ts': `${useChart} ${files['src/main.ts']}`,
    },
    'a library behind import()': {
      'src/pages/task.ts': page('task', "import('chart-kit');"),
    },
  };

  it.each(Object.keys(PLACES))(
    'adds up the files of every screen: %s',
    async place => {
      const result = await buildApp({
        files: { ...files, ...PLACES[place] },
        plugins,
      });
      expect(result.error).toBe(null);
      expect(result.sizes).toEqual({
        '/': result.sizeOf(...start, 'src/pages/home.ts'),
        '/tasks': result.sizeOf(...start, 'src/pages/tasks.ts'),
        '/tasks/:id': result.sizeOf(...start, 'src/pages/task.ts'),
      });
      const isHeavy = (address: string) => result.sizes[address] > 14;
      expect(Object.keys(result.sizes).filter(isHeavy).sort()).toEqual(
        {
          'no library': [],
          'a library in a page': ['/tasks/:id'],
          'a library in shared code': ['/tasks', '/tasks/:id'],
          'a library behind import()': [],
        }[place] || ['/', '/tasks', '/tasks/:id']
      );
    }
  );

  it.each<[string, InlineConfig]>([
    ['source maps', { build: { sourcemap: true } }],
    ['no minifying', { build: { minify: false } }],
    ['another folder and base', { base: '/app/', build: { assetsDir: 'x' } }],
    [
      'one chunk for packages',
      {
        build: {
          rolldownOptions: {
            output: {
              codeSplitting: { groups: [{ name: 'v', test: /node_modules/ }] },
            },
          },
        },
      },
    ],
  ])('measures the files as they are written with %s', async (_, config) => {
    const input = 'src/main.ts';
    const result = await buildApp(
      {
        files: { ...files, 'src/pages/task.ts': page('task', useChart) },
        plugins,
      },
      {},
      {
        ...config,
        build: {
          ...config.build,
          rolldownOptions: { ...config.build?.rolldownOptions, input },
        },
      }
    );
    expect(result.error).toBe(null);
    expect(result.sizes['/tasks/:id']).toBe(
      result.sizeOf(...start, 'src/pages/task.ts')
    );
    expect(result.sizes['/']).toBe(
      result.sizeOf(...start, 'src/pages/home.ts')
    );
  });

  it('finds a page whose code is in a chunk of another name', async () => {
    const groups = [{ name: 'p', test: /src.pages/ }];
    const result = await buildApp(
      { files, plugins },
      {},
      {
        build: {
          rolldownOptions: {
            input: 'src/main.ts',
            output: { codeSplitting: { groups } },
          },
        },
      }
    );
    const all = readdirSync(join(result.dist, 'assets'))
      .map(file => readFileSync(join(result.dist, 'assets', file)))
      .reduce((sum, code) => sum + brotliCompressSync(code).length, 0);
    expect(result.sizes['/']).toBe(Math.ceil(all / 10) / 100);
  });

  it('counts the one stylesheet of an app for every screen', async () => {
    const result = await buildApp(
      { files, plugins },
      {},
      {
        build: {
          cssCodeSplit: false,
          rolldownOptions: { input: 'src/main.ts' },
        },
      }
    );
    const css = readdirSync(join(result.dist, 'assets')).filter(file =>
      file.endsWith('.css')
    );
    expect(css).toHaveLength(1);
    const bytes = brotliCompressSync(
      readFileSync(join(result.dist, 'assets', css[0]))
    ).length;
    expect(result.sizes['/']).toBeCloseTo(
      result.sizeOf(...start, 'src/pages/home.ts') + bytes / 1000,
      1
    );
    const { error } = await buildApp(
      { files, plugins },
      { max: 1 },
      { build: { cssCodeSplit: false } }
    );
    // Vite does not say which files it is made of.
    expect(partsIn(error, '/')).toContainEqual([`assets/${css[0]}`]);
  });

  it('stops the build over the limit and says why', async () => {
    const result = await buildApp(
      { files: { ...files, 'src/shared.ts': useChart }, plugins },
      { max: '5 kB' }
    );
    expect(existsSync(result.dist)).toBe(false);
    const message = messageOf(result.error);
    const lines = message.split('\n');
    expect(lines[0]).toBe(
      '2 of 3 screens over the limit. To open a screen the browser loads this much JavaScript and CSS (Brotli):'
    );
    expect(lines[1]).toMatch(
      /^ {2}1\d\.\d\d kB {2}limit 5\.00 kB {2}\/tasks\/:id$/
    );
    expect(lines[2]).toMatch(/^ {2}1\d\.\d\d kB {2}limit 5\.00 kB {2}\/tasks$/);
    expect(lines.slice(3, 5)).toEqual([
      '',
      'The largest parts of /tasks/:id, each compressed alone:',
    ]);
    expect(lines[5]).toMatch(
      /^ {2}1\d\.\d\d kB {2}chart-kit +src\/pages\/task\.ts → src\/shared\.ts → chart-kit$/
    );
    // One cause: it is told once.
    expect(message.match(/The largest parts of/g)).toHaveLength(1);
    expect(lines.slice(-3)).toEqual([
      '',
      'Fix: load what a screen does not need at once with import(), or use a smaller package.',
      expect.stringMatching(
        /^If it needs it all, raise `max`, or give one screen a limit of its own: screens: \{ '\/tasks\/:id': '1\d kB' \}\.$/
      ),
    ]);
  });
});

describe('what screenSize() measures', () => {
  /** An app of route objects: `routes` is the array as it is written. */
  const withRoutes = (routes: string, files: Files = {}) => ({
    files: {
      ...PAGES,
      'src/main.ts': `import { createBrowserRouter } from '@lithent/router';
        import Root from './root';
        createBrowserRouter(${routes});`,
      ...files,
    },
  });
  const lazy = (name: string) => `lazy: () => import('./pages/${name}')`;

  it('has a line for every address that shows a screen', async () => {
    const { sizes, sizeOf, error } = await buildApp(
      withRoutes(`[
        { Component: Root, children: [
          { path: '/', ${lazy('tasks')}, children: [
            { index: true, ${lazy('home')} },
            { path: 'only/child', ${lazy('home')} },
          ] },
          { ${lazy('task')}, children: [{ path: '한글/:lang?', ${lazy('home')} }] },
          { path: 'files/*', ${lazy('home')} },
          { path: 'files/:a/:b/:c', ${lazy('task')} },
          { path: 'group', ${lazy('tasks')}, children: [{ path: 'x', ${lazy('home')} }] },
          { path: 'en?/about', ${lazy('home')} },
          { path: 'empty' },
          { path: 'data', loader: () => 1, ${lazy('home')} },
          { path: 'page', loader: () => 1, Component: Root },
          { path: 'part', loader: () => 1,
            lazy: () => import('./pages/home').then(page => ({ ...page })) },
          { path: 'logout', action: () => 1 },
          { path: ':never', ${lazy('home')} },
          { path: ':again', ${lazy('home')} },
          { path: '*', ${lazy('task')} },
        ] },
      ]`)
    );
    expect(error).toBe(null);
    const home = 'src/pages/home.ts';
    const tasks = 'src/pages/tasks.ts';
    const task = 'src/pages/task.ts';
    expect(sizes).toEqual({
      '/': sizeOf(tasks, home),
      '/only/child': sizeOf(tasks, home),
      '/한글/:lang?': sizeOf(task, home),
      '/files/*': sizeOf(home),
      '/files/:a/:b/:c': sizeOf(task),
      '/en?/about': sizeOf(home),
      '/empty': sizeOf(),
      '/data': sizeOf(home),
      '/page': sizeOf(),
      '/part': sizeOf(home),
      '/group': sizeOf(tasks),
      '/group/x': sizeOf(tasks, home),
      '/:never': sizeOf(home),
      '/*': sizeOf(task),
    });
  });

  it('counts a page of a package, also one that is imported at once', async () => {
    const packages = {
      'node_modules/@acme/pages/package.json':
        '{"name":"@acme/pages","type":"module","exports":{"./about":"./about.js"}}',
      'node_modules/@acme/pages/about.js': `import { chart } from 'chart-kit';
        export default () => chart();`,
    };
    const { sizes, error } = await buildApp(
      withRoutes(
        `[{ path: '/', Component: Root },
          { path: '/about', lazy: () => import('@acme/pages/about') }]`,
        packages
      )
    );
    expect(error).toBe(null);
    expect(sizes['/about'] - sizes['/']).toBeGreaterThan(13);
    const withData = await buildApp(
      withRoutes(
        `[{ path: '/about', loader: () => 1, lazy: () => import('@acme/pages/about') }]`,
        packages
      )
    );
    expect(withData.sizes['/about']).toBeGreaterThan(13);
    const over = await buildApp(
      withRoutes(
        `[{ path: '/about', lazy: () => import('@acme/pages/about') }]`,
        packages
      ),
      { max: 5000 }
    );
    expect(messageOf(over.error)).toMatch(
      /kB {2}chart-kit +@acme\/pages → chart-kit\n/
    );
  });

  it('starts from every page that shows the router, also behind import()', async () => {
    const { files } = withRoutes(`[{ path: '/', ${lazy('home')} }]`);
    const start = (seed: number) =>
      `globalThis.start = '${noise(500, seed)}'; import('./more'); import('./main');`;
    const { sizes, sizeOf, error } = await buildApp(
      {
        files: {
          ...files,
          'src/a.ts': start(11),
          'src/heavy.ts': `${useChart} ${start(12)}`,
          'src/z.ts': start(13),
          'src/more.ts': `globalThis.more = '${noise(4000, 14)}';`,
          // Never shows the router, however long one looks for it.
          'src/other.ts': `globalThis.other = '${noise(9000, 15)}'; import('./loop');`,
          'src/loop.ts': "import('./other'); globalThis.loop = 1;",
        },
      },
      {},
      {
        build: {
          rolldownOptions: {
            input: ['a', 'heavy', 'z', 'other'].map(name => `src/${name}.ts`),
          },
        },
      }
    );
    expect(error).toBe(null);
    // `sizeOf()` adds main.ts: here it is the chunk behind `import()`.
    expect(sizes).toEqual({ '/': sizeOf('src/heavy.ts', 'src/pages/home.ts') });
  });

  const main = '<script type="module" src="/src/main.ts"></script>\n';
  const stats = '<script type="module" src="/src/stats.ts"></script>\n';
  const link = '<link rel="stylesheet" href="/src/site.css">';
  const site = {
    ...objects.files,
    'src/stats.ts': `globalThis.stats = '${noise(9000, 31)}';`,
    'src/small.ts': `globalThis.small = '${noise(500, 32)}';`,
    'src/site.css': `.site { content: '${noise(3000, 33)}' }`,
  };
  it.each<[string, Files, InlineConfig['build']]>([
    ['one page', { 'index.html': main }, {}],
    ['a stylesheet of the page', { 'index.html': `${link}${main}` }, {}],
    ['two pages with one start', { 'index.html': main, 'b.html': main }, {}],
    [
      // Vite takes away the entries of the first and the last.
      'the page with the most, of three',
      {
        'index.html': `${stats}${main}`,
        'b.html': `${main}<script type="module" src="/src/small.ts"></script>`,
        'c.html': stats,
      },
      {},
    ],
    [
      'two pages with one stylesheet',
      { 'index.html': `${link}${main}`, 'b.html': `${link}${main}` },
      {},
    ],
    [
      'a stylesheet that a page without the router has too',
      { 'index.html': `${link}${main}`, 'b.html': main, 'c.html': link },
      {},
    ],
    [
      'an entry of only imports',
      { 'index.html': main },
      {
        modulePreload: { polyfill: false },
        rolldownOptions: {
          output: { codeSplitting: { groups: [{ name: 'm', test: /main/ }] } },
        },
      },
    ],
  ])('starts from the HTML as the browser does: %s', async (_, pages, more) => {
    const input = Object.keys(pages);
    const build = {
      ...more,
      rolldownOptions: { ...more?.rolldownOptions, input },
    };
    const files = { ...site, ...pages };
    const result = await buildApp({ files }, {}, { build });
    const { error, report, sizes, sizeFrom } = result;
    expect(error).toBe(null);
    expect(report).not.toContain('Not counted');
    expect(sizes).toEqual({
      '/': sizeFrom('index.html', 'src/pages/home.ts'),
      '/tasks': sizeFrom('index.html', 'src/pages/tasks.ts'),
      '/tasks/:id': sizeFrom('index.html', 'src/pages/task.ts'),
    });
    const failed = await buildApp({ files }, { max: '1 kB' }, { build });
    const ways = partsIn(failed.error, '/tasks/:id').map(([, way]) => way);
    expect(ways).toContainEqual(
      expect.stringMatching(/^(index|b)\.html → src\/main\.ts → /)
    );
    if (pages['index.html'].includes(link)) {
      expect(ways).toContainEqual(expect.stringContaining('from src/site.css'));
    }
  });

  it('says what a screen loads that this build does not have', async () => {
    const files = {
      ...objects.files,
      'src/start.ts':
        "import 'https://cdn.example/start.js'; import('./main');",
      'src/pages/task.ts': page('task', "import 'cdn-kit';"),
      // Loaded by an open screen.
      'src/pages/home.ts': page('home', "import('later-kit');"),
    };
    const rolldownOptions = {
      input: 'src/start.ts',
      external: ['cdn-kit', 'later-kit'],
    };
    const line =
      'Not counted, as this build does not have it: https://cdn.example/start.js, cdn-kit.';
    const lines = async (options: ScreenSizeOptions) => {
      const { report, error, warnings } = await buildApp({ files }, options, {
        build: { rolldownOptions },
      });
      expect(warnings).toEqual([]);
      return (error ? messageOf(error) : report!).trim().split('\n');
    };
    expect((await lines({})).at(-2)).toBe(line);
    expect((await lines({ max: '90 kB' })).at(-1)).toBe(line);
    expect((await lines({ max: '1 kB' }))[4]).toBe(line);
  });

  it('does not count a stylesheet that is only loaded by its URL', async () => {
    const url = "import url from '../style.css?url'; globalThis.url = url;";
    const style = `.style { content: '${noise(3000, 34)}' }`;
    const pageOf = async (files: Files) => {
      const { sizes, sizeOf, dist } = await buildApp(
        {
          files: {
            ...ROUTER,
            'src/main.ts': ONE,
            'src/pages/task.ts': page('task', url),
            'src/style.css': style,
            ...files,
          },
        },
        {},
        {
          build: {
            cssCodeSplit: false,
            rolldownOptions: { input: 'src/main.ts' },
          },
        }
      );
      const css = readdirSync(join(dist, 'assets'))
        .filter(name => name.endsWith('.css'))
        .map(name =>
          brotliCompressSync(readFileSync(join(dist, 'assets', name)))
        )
        .map(({ length }) => length / 1000);
      return [css, sizes['/'] - sizeOf('src/pages/task.ts')] as const;
    };
    const [one, none] = await pageOf({});
    expect(one).toHaveLength(1);
    expect(none).toBe(0);
    // The same file, which the page now also loads by itself.
    const [same, added] = await pageOf({
      'src/pages/task.ts': page(
        'task',
        `${url} import '../style.css'; import small from './small.css?url'; globalThis.small = small;`
      ),
      'src/pages/small.css': `.small { content: '${noise(6000, 38)}' }`,
    });
    expect(same).toHaveLength(2);
    expect(added).toBeCloseTo(Math.min(...same), 1);
    // The styles of the app, next to the file of the same name.
    const [both, other] = await pageOf({
      'src/pages/task.ts': page('task', `${url} import './task.css';`),
      'src/pages/task.css': `.task { content: '${noise(6000, 35)}' }`,
    });
    expect(both).toHaveLength(2);
    expect(other).toBeCloseTo(Math.max(...both), 1);
  });

  it('is not misled by the text of a page', async () => {
    const { sizes, sizeOf, error } = await buildApp({
      files: {
        ...objects.files,
        'src/main.ts': `import text from './pages/home.ts?raw';
          globalThis.text = text; ${objects.files['src/main.ts']}`,
        // The bundler comes to this text after the page, to the other before.
        'src/shared.ts': "import './shared/1';",
        'src/shared/1.ts': "import './2';",
        'src/shared/2.ts': "import './3';",
        'src/shared/3.ts': `import text from '../pages/task.ts?raw';
          globalThis.text = text;`,
      },
    });
    expect(error).toBe(null);
    expect(sizes['/']).toBe(sizeOf('src/pages/home.ts'));
    expect(sizes['/tasks/:id']).toBe(sizeOf('src/pages/task.ts'));
  });

  it('counts a stylesheet where another plugin put it', async () => {
    const inline: Plugin = {
      name: 'css-in-js',
      enforce: 'post',
      generateBundle(_, bundle) {
        for (const [name, output] of Object.entries(bundle)) {
          if (name.endsWith('.css')) delete bundle[name];
          else if (output.type === 'chunk') output.code += ';globalThis.css=1;';
        }
      },
    };
    const { sizes, dist, error, report } = await buildApp({
      files: objects.files,
      plugins: () => [inline],
    });
    expect(error).toBe(null);
    expect(report).not.toContain('Not counted');
    const files = readdirSync(join(dist, 'assets'));
    const written = files
      .filter(name => /^(main|home)-/.test(name))
      .map(name => readFileSync(join(dist, 'assets', name)))
      .map(code => brotliCompressSync(code).length);
    expect(written).toHaveLength(2);
    expect(sizes['/']).toBe(Math.ceil((written[0] + written[1]) / 10) / 100);
  });

  it('warns when it may not know every route', async () => {
    const measure = (code: string) => {
      const { files } = withRoutes('routes');
      return buildApp({
        files: {
          ...files,
          'src/main.ts': files['src/main.ts'].replace(
            'createBrowserRouter(',
            `const routes = [{ path: '/', ${lazy('home')} }]; ${code} createBrowserRouter(`
          ),
        },
      });
    };
    const unsure = await measure('globalThis.change(routes);');
    expect(unsure.error).toBe(null);
    expect(unsure.warnings.join()).toContain(
      'Not every route may be measured:\n  src/main.ts:3 `globalThis.change(routes)` gets the routes, and may change them'
    );
    // Not about the routes.
    const sure = await measure('import(globalThis.name);');
    expect(sure.warnings.join()).not.toContain('Not every route');
  });

  it('measures the files for browsers of today, not their old copies', async () => {
    const old = { entryFileNames: 'old.js', chunkFileNames: 'old-[hash].js' };
    // What @vitejs/plugin-legacy does: a first output that Vite is told about.
    const legacy: Plugin = {
      name: 'legacy',
      configResolved(config) {
        Object.assign(config, {
          isOutputOptionsForLegacyChunks: (output: {
            entryFileNames: unknown;
          }) => output.entryFileNames === old.entryFileNames,
        });
      },
    };
    const banner = `globalThis.old = '${noise(9000, 2)}';`;
    const output = [{ ...old, banner }, {}];
    const input = 'src/main.ts';
    const apps = [output, output.slice(0, 1)].map(output =>
      buildApp(
        { files: objects.files, plugins: () => [legacy] },
        {},
        { build: { rolldownOptions: { input, output } } }
      )
    );
    const [both, only] = await Promise.all(apps);
    expect(both.sizes['/']).toBe(both.sizeOf('src/pages/home.ts'));
    expect(only.sizes['/']).toBeGreaterThan(both.sizes['/'] + 5);
    const { error } = await buildApp(
      { files: objects.files, plugins: () => [legacy] },
      { max: '4 kB' },
      { build: { rolldownOptions: { input, output } } }
    );
    expect(error).toBe(null);
  });

  it('names the router of a screen when the app has two', async () => {
    const { report, error } = await buildApp({
      files: {
        ...PAGES,
        'src/main.ts': `import { createBrowserRouter } from '@lithent/router';
          import Root from './root';
          createBrowserRouter([{ path: '/', Component: Root }]);
          createBrowserRouter([{ path: '/', ${lazy('task')} }]);`,
        // Not in this build: a story of a component.
        'src/story.ts': `import { createBrowserRouter } from '@lithent/router';
          createBrowserRouter([{ path: '/story', ${lazy('home')} }]);`,
      },
    });
    expect(error).toBe(null);
    expect(report!.match(/kB {2}\/.*/g)).toEqual([
      'kB  /  (src/main.ts:4)',
      'kB  /  (src/main.ts:3)',
    ]);
  });

  it('leaves out a route that draws no screen', async () => {
    const { files } = APPS['routes.ts'];
    const { sizes, error } = await buildApp({
      files: {
        ...files,
        'src/routes.ts': `export default [
          { index: true, file: 'pages/home.ts' },
          { path: 'feed.xml', file: 'pages/feed.ts' },
        ];`,
        'src/pages/feed.ts': `import { list } from '../list.server';
          export const loader = () => new Response(list);`,
        'src/list.server.ts': `export const list = '${noise(9000, 3)}';`,
      },
      plugins: () => [lithentRouter({ typegen: false, serverLoaders: true })],
    });
    expect(error).toBe(null);
    expect(Object.keys(sizes)).toEqual(['/']);
  });

  it('measures the browser build only', async () => {
    const { inline, root, dist, error } = await buildApp(APPS['routes.ts'], {
      max: '30 kB',
    });
    expect(error).toBe(null);
    const logs: string[] = [];
    const warnings: string[] = [];
    const quiet = { ...createLogger('silent') };
    const config = (options: ScreenSizeOptions): InlineConfig => ({
      ...inline,
      customLogger: {
        ...quiet,
        info: text => void logs.push(text),
        warn: text => void warnings.push(text),
      },
      plugins: [lithentRouter({ typegen: false }), screenSize(options)],
    });
    // Far below the limit, were it measured.
    await build({ ...config({ max: 1 }), build: { ssr: 'src/main.ts' } });
    expect(existsSync(dist)).toBe(true);
    expect(logs.join()).not.toContain('lithent-screen-size');

    const builder = await createBuilder({
      ...config({ max: '30 kB' }),
      environments: {
        ssr: {
          build: { rolldownOptions: { input: join(root, 'src/main.ts') } },
        },
      },
    });
    for (const name of ['client', 'ssr']) {
      await builder.build(builder.environments[name]);
    }
    expect(logs.filter(text => text.includes('screen-size'))).toHaveLength(1);
  });
});

describe('the limits of screenSize()', () => {
  it('says which screen is the closest to its limit', async () => {
    const { report, sizes, sizeOf } = await buildApp(objects, {
      max: '1 MB',
      screens: { tasks: 5000, '/tasks/:id': '0.1mb' },
    });
    expect(sizes).toEqual({});
    const size = sizeOf('src/pages/tasks.ts').toFixed(2);
    expect(report).toBe(
      `\n[lithent-screen-size] Every screen is within its limit. The closest is /tasks: ${size} kB of 5.00 kB.`
    );
  });

  it('prints the size of every screen without a limit', async () => {
    const { report, warnings, sizeOf } = await buildApp(objects);
    const lines = report!.split('\n');
    expect(lines[1]).toBe(
      '[lithent-screen-size] To open a screen the browser loads this much JavaScript and CSS (Brotli):'
    );
    expect(lines.slice(2, 5).map(line => line.split('kB  ')[1])).toEqual([
      '/tasks/:id',
      '/tasks',
      '/',
    ]);
    expect(lines[5]).toBe(
      `${sizeOf().toFixed(2)} kB of it is the same for every screen.`
    );
    expect(lines.slice(6)).toEqual([
      'Give screenSize() a `max` to stop a build that goes over it.',
    ]);
    expect(warnings).toEqual([]);
    const one = await buildApp({
      files: { ...objects.files, 'src/main.ts': ONE },
    });
    expect(one.report!.split('\n').slice(2)).toEqual([
      `  ${one.sizeOf('src/pages/task.ts').toFixed(2)} kB  /`,
      'Give screenSize() a `max` to stop a build that goes over it.',
    ]);
  });

  it('takes a screen at its limit, and the limit that it proposes', async () => {
    const files = { ...objects.files, 'src/main.ts': ONE };
    const { bytesOf } = await buildApp({ files });
    const bytes = bytesOf('src/pages/task.ts');
    expect((await buildApp({ files }, { max: bytes })).error).toBe(null);
    const { error } = await buildApp({ files }, { max: bytes - 1 });
    expect(messageOf(error)).toMatch(/^1 of 1 screen over the limit\./);
    const [, address, size] = /screens: \{ '(.+)': '(.+)' \}/.exec(error!)!;
    expect(
      (await buildApp({ files }, { max: 1, screens: { [address]: size } }))
        .error
    ).toBe(null);
  });

  it('forgets the build before', async () => {
    const plugins = screenSize({ max: '4 kB' });
    const first = await buildApp({
      files: objects.files,
      plugins: () => plugins,
    });
    const again = async (code: string) => {
      const logs: string[] = [];
      writeFileSync(join(first.root, 'src/shared.ts'), code);
      const failed = await build({
        ...first.inline,
        customLogger: {
          ...createLogger('silent'),
          info: text => void logs.push(text),
        },
        plugins,
      }).then(
        () => false,
        () => true
      );
      return [failed, logs.filter(text => text.includes('screen-size')).length];
    };
    expect(await again(useChart)).toEqual([true, 0]);
    expect(await again('')).toEqual([false, 1]);
  });

  it('gives a screen a limit of its own', async () => {
    const heavy = {
      files: {
        ...objects.files,
        'src/pages/task.ts': page('task', useChart),
      },
    };
    const limited = (screens: ScreenSizeOptions['screens'], max?: number) =>
      buildApp(heavy, { max, screens });
    expect((await limited({}, 5000)).error).toContain('1 of 3 screens');
    expect((await limited({ '/tasks/:id': '30 kB' }, 5000)).error).toBe(null);
    const { error } = await limited({ '/tasks/:id': '5 kB' });
    expect(messageOf(error)).toContain('limit 5.00 kB  /tasks/:id\n');
    expect(partsIn(error, '/tasks/:id')[0][0]).toBe('chart-kit');
  });

  it('tells every cause, and one cause once', async () => {
    const { error } = await buildApp(
      {
        files: {
          ...objects.files,
          'node_modules/editor-kit/package.json':
            '{"name":"editor-kit","type":"module","main":"index.js"}',
          'node_modules/editor-kit/index.js': module('editor', 30000, 9),
          'src/pages/task.ts': page('task', useChart),
          'src/pages/tasks.ts': page('a longer page', useChart),
          'src/pages/home.ts': page(
            'home',
            "import { editor } from 'editor-kit'; globalThis.editor = editor;"
          ),
        },
      },
      { max: 5000 }
    );
    expect(messageOf(error).match(/The largest parts of \S+/g)).toEqual([
      'The largest parts of /,',
      'The largest parts of /tasks,',
    ]);
  });

  it('lists the largest parts, whatever the number of files', async () => {
    const parts = (count: number, last = '') =>
      Object.fromEntries(
        Array.from({ length: count }, (_, i) => [
          `src/parts/${i}.ts`,
          i === count - 1 && last
            ? last
            : `globalThis.part${i} = '${noise(500, i + 20)}';`,
        ])
      );
    const over = async (count: number, last?: string) => {
      const imports = Array.from(
        { length: count },
        (_, i) => `import '../parts/${i}';`
      );
      const { error } = await buildApp(
        {
          files: {
            ...objects.files,
            'src/main.ts': ONE,
            'src/pages/task.ts': page('task', imports.join(' ')),
            ...parts(count, last),
          },
        },
        { max: 1000 }
      );
      return partsIn(error, '/');
    };
    // No part is a tenth of the screen.
    expect(await over(30)).toHaveLength(5);
    const [first, ...others] = await over(
      30,
      `globalThis.last = '${noise(2000, 9)}';`
    );
    expect(first).toEqual([
      'src/parts/29.ts',
      'src/pages/task.ts → src/parts/29.ts',
    ]);
    expect(others).toHaveLength(4);
  });

  it('tells at most three causes', async () => {
    const names = ['a', 'b', 'c', 'd', 'e'];
    const { error } = await buildApp(
      {
        files: {
          ...PAGES,
          ...Object.fromEntries(
            names.map((name, i) => [
              `src/pages/${name}.ts`,
              page(name, `globalThis.${name} = '${noise(9000, i + 40)}';`),
            ])
          ),
          'src/main.ts': `import { createBrowserRouter } from '@lithent/router';
            createBrowserRouter([${names
              .map(
                name =>
                  `{ path: '${name}', lazy: () => import('./pages/${name}') }`
              )
              .join()}]);`,
        },
      },
      { max: 1000 }
    );
    expect(messageOf(error)).toMatch(/^5 of 5 screens over the limit/);
    expect(error).not.toContain('more');
    expect(error!.match(/The largest parts of/g)).toHaveLength(3);
    // A page is its own cause: there is no way to tell.
    const [, first] = /parts of (\S+),/.exec(error!)!;
    expect(partsIn(error, first)[0]).toEqual([`src/pages${first}.ts`]);
  });

  it('names a part by its package and the shortest way to it', async () => {
    const kit = (name: string, dir = `node_modules/${name}`): Files => ({
      [`${dir}/package.json`]: `{"name":"${name}","type":"module","main":"a.js"}`,
      [`${dir}/a.js`]: `globalThis.a = '${noise(4000, name.length)}';`,
      [`${dir}/b.js`]: `globalThis.b = '${noise(4000, name.length + 50)}';`,
    });
    const virtual: Plugin = {
      name: 'virtual',
      resolveId: id => (id === 'virtual:big' ? '\0virtual:big' : null),
      load: id =>
        id === '\0virtual:big'
          ? `globalThis.big = '${noise(4000, 33)}';`
          : null,
    };
    const { error } = await buildApp(
      {
        plugins: () => [virtual],
        files: {
          ...objects.files,
          ...kit('kit-one'),
          ...kit('@acme/two'),
          ...kit('deep-kit', 'node_modules/kit-one/node_modules/deep-kit'),
          'node_modules/kit-one/c.js': "import 'deep-kit';",
          'node_modules/kit-one/a.js': `import './c.js'; globalThis.a = '${noise(4000, 3)}';`,
          'src/main.ts': ONE,
          'src/pages/task.ts': page(
            'task',
            `import 'kit-one'; import '../far'; import '@acme/two/b.js'; import 'virtual:big';`
          ),
          'src/far.ts': "import '@acme/two'; import './further';",
          'src/further.ts': "import 'kit-one/b.js';",
        },
      },
      { max: 1000 }
    );
    expect(Object.fromEntries(partsIn(error, '/').slice(0, 4))).toEqual({
      'kit-one': 'src/pages/task.ts → kit-one',
      '@acme/two': 'src/pages/task.ts → @acme/two',
      'deep-kit': 'src/pages/task.ts → kit-one → deep-kit',
      'virtual:big': 'src/pages/task.ts → virtual:big',
    });
  });

  it('tells the way from the page, else from the layout or the entry', async () => {
    const wayWith = async (files: Files) => {
      const { error } = await buildApp(
        { files: { ...objects.files, ...files } },
        { max: 5000 }
      );
      return partsIn(error, '/tasks/:id')[0];
    };
    const inEntry = `${useChart} ${objects.files['src/main.ts']}`;
    const inRoot = page('root', useChart);
    expect(
      await wayWith({
        'src/main.ts': inEntry,
        'src/root.ts': inRoot,
        'src/pages/task.ts': `${page('task', useChart)}
          globalThis.task = '${noise(900, 60)}';`,
      })
    ).toEqual(['chart-kit', 'src/pages/task.ts → chart-kit']);
    expect(
      await wayWith({
        'src/main.ts': inEntry,
        'src/pages/home.ts': 'export default () => 1;',
        'src/pages/tasks.ts': 'export default () => 1;',
      })
    ).toEqual(['chart-kit', 'src/main.ts → chart-kit']);
    expect(await wayWith({ 'src/root.ts': inRoot })).toEqual([
      'chart-kit',
      'src/root.ts → chart-kit',
    ]);
  });

  it('gives a part the size it has alone, minified as the build', async () => {
    const words = Array.from({ length: 60 }, (_, i) => i + 70);
    const nameOf = (word: number) => `draw_${noise(9, word * 31)}`;
    // Names that only minifying shortens, in code that only others use.
    const kit = words.map(
      word => `const ${nameOf(word)} = first_argument => {
        // ${noise(40, word)}
        return first_argument + '${noise(9, word)}';
      };`
    );
    const files = {
      ...objects.files,
      'src/main.ts': ONE,
      'node_modules/chart-kit/index.js': `${kit.join('\n')}
        export default [...[${words.map(nameOf)}], ${words.map(nameOf)}];`,
      'src/pages/task.ts': page(
        'task',
        "import kit from 'chart-kit'; globalThis.kit = kit;"
      ),
    };
    const sizeWith = async (minify: boolean) => {
      const { error } = await buildApp(
        { files },
        { max: 1 },
        { build: { minify, rolldownOptions: { input: 'src/main.ts' } } }
      );
      return Number(/([\d.]+) kB {2}chart-kit/.exec(error!)![1]);
    };
    const small = await sizeWith(true);
    // The text alone takes 0.35 kB: nothing is left out.
    expect(small).toBeGreaterThan(0.35);
    expect(small).toBeLessThan(0.6);
    const large = await sizeWith(false);
    expect(large).toBeGreaterThan(0.7);
    expect(large).toBeLessThan(1.2);
  });

  it('adds up a package in two files, whatever plugins do to them', async () => {
    const kit = 'node_modules/two-files';
    const indent: Plugin = {
      name: 'indent',
      renderChunk: code => ({ code: code.replaceAll('\n', '\n '), map: null }),
    };
    const { error } = await buildApp(
      {
        plugins: () => [indent],
        files: {
          ...objects.files,
          [`${kit}/package.json`]: '{"name":"two-files","type":"module"}',
          [`${kit}/a.js`]: `globalThis.a = '${noise(4000, 30)}';`,
          [`${kit}/b.js`]: `globalThis.b = '${noise(4000, 31)}';`,
          'src/shared.ts': "import 'two-files/a.js';",
          'src/pages/task.ts': page(
            'task',
            "import '../shared'; import 'two-files/b.js';"
          ),
        },
      },
      { max: 5000 }
    );
    const [, size] = /([\d.]+) kB {2}two-files /.exec(messageOf(error))!;
    expect(Math.round(Number(size))).toBe(5);
  });

  it('counts what is left of a part, where it comes from', async () => {
    const { error } = await buildApp(
      {
        files: {
          ...objects.files,
          'src/main.ts': ONE,
          // Minifying moves a function into the one place that calls it.
          'node_modules/chart-kit/index.js': `export function draw(list) {
            const names = [];
            for (const item of list) names.push(item + \`${noise(2000, 21)}
              ${noise(2000, 24)}\`);
            return names;
          }`,
          // And drops what nothing uses.
          'src/unused.ts': `globalThis.f = () => {
            class Unused { text() { return '${noise(8000, 22)}'; } }
            return '${noise(2000, 23)}';
          };`,
          'src/pages/task.ts': page(
            'task',
            "import { draw } from 'chart-kit'; import '../unused'; globalThis.d = l => draw(l);"
          ),
        },
      },
      { max: 1 }
    );
    const sizes = [...messageOf(error).matchAll(/^ +([\d.]+) kB {2}(\S+)/gm)]
      .map(([, size, name]) => [name, Math.round(Number(size))])
      .slice(1, 3);
    expect(sizes).toEqual([
      ['chart-kit', 3],
      ['src/unused.ts', 1],
    ]);
  });

  it('lists the heaviest screens of many', async () => {
    const over = async (count: number) => {
      const { error } = await buildApp(
        {
          files: {
            ...PAGES,
            'src/main.ts': `import { createBrowserRouter } from '@lithent/router';
              createBrowserRouter([${Array.from(
                { length: count },
                (_, i) =>
                  `{ path: 'a${i}', lazy: () => import('./pages/${i ? 'home' : 'task'}') }`
              ).join()}]);`,
          },
        },
        { max: 1 }
      );
      const [first, ...lines] = messageOf(error).split('\n');
      expect(first).toContain(`${count} of ${count} screens over the limit`);
      expect(lines[0]).toMatch(/ \/a0$/);
      return lines.slice(0, lines.indexOf(''));
    };
    expect(await over(10)).toHaveLength(10);
    const lines = await over(13);
    expect(lines).toHaveLength(11);
    expect(lines.at(-1)).toBe('  and 3 more');
  });

  it('names the file of a stylesheet that two screens share', async () => {
    const { error } = await buildApp(
      {
        files: {
          ...objects.files,
          'src/pages/shared.css': `.shared { content: '${noise(4000, 36)}' }`,
          'src/pages/task.css': `.task { content: '${noise(3000, 37)}' }`,
          'src/pages/text.css': '.text { color: red }',
          'src/pages/tasks.ts': page('tasks', "import './shared.css';"),
          'src/pages/task.ts': page(
            'task',
            "import './shared.css'; import './task.css'; import text from './text.css?inline'; import raw from './text.css?raw'; globalThis.text = text + raw;"
          ),
        },
      },
      { max: 1000 }
    );
    expect(partsIn(error, '/tasks/:id')).toContainEqual([
      expect.stringMatching(/^assets\/shared-.+\.css$/),
      'from src/pages/shared.css',
    ]);
    expect(partsIn(error, '/tasks/:id')).toContainEqual([
      expect.stringMatching(/^assets\/task-.+\.css$/),
      'from src/pages/task.css',
    ]);
  });

  it('names a stylesheet, a package of the workspace and a shared file', async () => {
    const site = Object.fromEntries(
      Object.entries(objects.files).map(([name, text]) => [
        name.startsWith('src/') ? `apps/site/${name}` : name,
        text,
      ])
    );
    const { error } = await buildApp(
      {
        files: {
          ...site,
          'package.json': '{"name":"all-apps"}',
          'apps/site/package.json': '{"name":"site"}',
          'apps/site/src/root.ts': page(
            'root',
            "import './root.css'; import '../../../packages/kit/src/kit'; import '../../../notes';"
          ),
          'apps/site/src/root.css': `.root { content: '${noise(9000, 5)}' }`,
          'packages/kit/package.json': '{"name":"@acme/kit"}',
          'packages/kit/src/kit.ts': `globalThis.kit = '${noise(6000, 8)}';`,
          'notes.ts': `globalThis.notes = '${noise(3000, 9)}';`,
        },
      },
      { max: 5000 },
      { root: 'apps/site' }
    );
    const lines = messageOf(error).split('\n');
    const at = lines.indexOf(
      'The largest parts of /tasks/:id, each compressed alone:'
    );
    expect(
      lines
        .slice(at + 1, at + 4)
        .map(line => line.trim().split(/ {2,}/).slice(1))
    ).toEqual([
      [expect.stringMatching(/^assets\/main-.+\.css$/), 'from src/root.css'],
      ['@acme/kit', 'src/root.ts → @acme/kit'],
      ['../../notes.ts', 'src/root.ts → ../../notes.ts'],
    ]);
  });

  it.each([
    ['30', '"30"'],
    ['30 kb/s', '"30 kb/s"'],
    ['-1kB', '"-1kB"'],
    ['', '""'],
    [0, '0'],
    [NaN, 'null'],
  ])('does not take %j for a size', (size, shown) => {
    const why = (option: string) =>
      `screenSize(): ${option} is ${shown}, which is not a size. Give a number of bytes, or text such as '30 kB'.`;
    expect(() => screenSize({ max: size })).toThrow(why('max'));
    expect(() => screenSize({ screens: { '/a': size } })).toThrow(
      why("screens['/a']")
    );
  });

  it('stops at a limit for an address that is no screen', async () => {
    const { error, dist } = await buildApp(objects, {
      max: '1 MB',
      screens: { '/task/:id': '1 MB' },
    });
    expect(messageOf(error)).toBe(
      'screenSize() has a limit for /task/:id, which is no screen of this build. The screens are /tasks/:id, /tasks, /.'
    );
    expect(existsSync(dist)).toBe(false);
  });

  it('never passes an app that it cannot measure', async () => {
    const stops = async (files: Files, message: string, input = 'main') => {
      const { error, dist } = await buildApp(
        { files: { ...PAGES, ...files } },
        { max: '1 MB' },
        { build: { rolldownOptions: { input: `src/${input}.ts` } } }
      );
      expect(messageOf(error)).toContain(message);
      expect(existsSync(dist)).toBe(false);
    };
    const start = "import { createBrowserRouter } from '@lithent/router';";
    await stops(
      {
        'src/main.ts': `${start}
          const routes = [
            { path: '/', lazy: () => import('./pages/home') },
          ];
          routes.push({ path: '/more', lazy: () => import('./pages/task') });
          createBrowserRouter(routes);`,
      },
      "Cannot measure the screens. Cannot read the routes at src/main.ts:2: `[ { path: '/', lazy: () => import('./pages/home') }, ]` is changed at src/main.ts:5."
    );
    const external = {
      rolldownOptions: { external: [/pages.home|^chart-kit/] },
    };
    for (const [from, name] of [
      ['./pages/home', 'src/pages/home.ts'],
      ['chart-kit', 'chart-kit'],
    ]) {
      const { error } = await buildApp(
        {
          files: {
            ...PAGES,
            'src/main.ts': `${start}
              createBrowserRouter([{ path: '/', lazy: () => import('${from}') }]);`,
          },
        },
        {},
        {
          build: {
            rolldownOptions: {
              ...external.rolldownOptions,
              input: 'src/main.ts',
            },
          },
        }
      );
      expect(messageOf(error)).toBe(
        `Cannot measure /: ${name} is not in this build.`
      );
    }
    await stops(
      { 'src/main.ts': 'console.log(1);' },
      'Cannot measure the screens. No routes found'
    );
    await stops(
      {
        'src/main.ts': `${start} createBrowserRouter([{ path: '/', lazy: () => import('./pages/home') }]);`,
        'src/widget.ts': 'console.log(1);',
      },
      'This build has no screen to measure: no entry leads to src/main.ts:1. Give screenSize() only to the build that makes the files for the browser.',
      'widget'
    );
  });
});
