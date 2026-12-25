// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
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
    ({ message }: Error) => message
  );
  const dist = join(root, 'dist');
  const read = (file: string) => readFileSync(join(dist, file));
  const report = logs.find(text => text.includes('[lithent-screen-size]'));
  const sizes = Object.fromEntries(
    [...(report || '').matchAll(/^ +([\d.]+) kB {2}(.+)$/gm)].map(
      ([, size, address]) => [address, Number(size)]
    )
  );

  /** The size of a screen, by the files that Vite's manifest names. */
  const sizeOf = (...modules: string[]) => {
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
    return Math.ceil(bytes.reduce((a, b) => a + b, 0) / 10) / 100;
  };
  return { root, dist, error, report, sizes, sizeOf, warnings, inline };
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
    const { sizes, sizeOf, error } = await buildApp(
      {
        files: {
          ...files,
          'src/start.ts': `globalThis.start = '${noise(500, 11)}'; import('./main');`,
          'src/heavy.ts': `${useChart} import('./main');`,
          'src/other.ts': `globalThis.other = '${noise(9000, 12)}';`,
        },
      },
      {},
      {
        build: {
          rolldownOptions: {
            input: ['src/start.ts', 'src/heavy.ts', 'src/other.ts'],
          },
        },
      }
    );
    expect(error).toBe(null);
    // `sizeOf()` adds main.ts: here it is the chunk behind `import()`.
    expect(sizes).toEqual({ '/': sizeOf('src/heavy.ts', 'src/pages/home.ts') });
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
    const { report, warnings } = await buildApp(objects);
    const lines = report!.split('\n');
    expect(lines[1]).toBe(
      '[lithent-screen-size] To open a screen the browser loads this much JavaScript and CSS (Brotli):'
    );
    expect(lines.slice(2, 5).map(line => line.split('kB  ')[1])).toEqual([
      '/tasks/:id',
      '/tasks',
      '/',
    ]);
    expect(lines[5]).toMatch(
      /^\d\.\d\d kB of it is the same for every screen\.$/
    );
    expect(lines.slice(6)).toEqual([
      'Give screenSize() a `max` to stop a build that goes over it.',
    ]);
    expect(warnings).toEqual([]);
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
