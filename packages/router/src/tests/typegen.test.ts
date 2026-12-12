// @vitest-environment node
import { execFileSync, spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { build, createServer } from 'vite';
import { index, route } from '../routes';
import {
  DEFAULT_TYPEGEN_DIR,
  extractParamsFromPath,
  generateRouteTypes,
  runTypegenCli,
} from '../typegen';
import lithentRouter, { ROUTES_MODULE } from '../vite';

const repoRoot = resolve(__dirname, '../../../..');
const tscBin = resolve(repoRoot, 'node_modules/.bin/tsc');
const routerDistTypes = resolve(__dirname, '../../dist/index.d.ts');
const lithentDistTypes = resolve(repoRoot, 'dist/index.d.ts');
const cliBin = resolve(__dirname, '../../bin/lithent-router.mjs');

const tempDirs: string[] = [];
const makeTemp = (prefix: string) => {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
};

afterAll(() => {
  for (const dir of tempDirs) rmSync(dir, { recursive: true, force: true });
});

const writeFile = (root: string, rel: string, content: string) => {
  const full = join(root, rel);
  mkdirSync(join(full, '..'), { recursive: true });
  writeFileSync(full, content, 'utf8');
  return full;
};

describe('route type generation (+types, #161, DC-37)', () => {
  it('extracts required, optional, splat, hyphenated, and inherited params from route paths', () => {
    const root = extractParamsFromPath('');
    expect([...root.entries()]).toEqual([]);

    const cat = extractParamsFromPath(':category', root);
    expect([...cat.entries()]).toEqual([['category', true]]);

    const nested = extractParamsFromPath(':item-id/:lang?/edit?/*', cat);
    expect([...nested.entries()]).toEqual([
      ['category', true],
      ['item-id', true],
      ['lang', false],
      ['*', true],
    ]);

    // Child upgrading an optional ancestor param to required
    const upgraded = extractParamsFromPath(':lang/view', nested);
    expect(upgraded.get('lang')).toBe(true);

    // Non-matching colon segments follow match.ts paramRe (/^:[\w-]+$/)
    const invalid = extractParamsFromPath(':foo.bar/::bad/:ok-1');
    expect([...invalid.entries()]).toEqual([['ok-1', true]]);
  });

  it('generates +types files that pass strict tsc --noEmit across nested, dynamic/optional/splat, loaders, actions, validateSearch, ErrorBoundary, meta, matches, shared files, and mdx, and rejects type errors', () => {
    const dir = makeTemp('lithent-typegen-tsc-');

    writeFile(
      dir,
      'tsconfig.json',
      JSON.stringify(
        {
          compilerOptions: {
            target: 'ESNext',
            module: 'ESNext',
            moduleResolution: 'bundler',
            strict: true,
            noEmit: true,
            skipLibCheck: true,
            jsx: 'preserve',
            jsxFactory: 'h',
            jsxFragmentFactory: 'Fragment',
            rootDirs: ['.', `./${DEFAULT_TYPEGEN_DIR}`],
            paths: {
              '@lithent/router': [routerDistTypes],
              lithent: [lithentDistTypes],
            },
          },
          include: ['src/**/*', `${DEFAULT_TYPEGEN_DIR}/**/*`],
        },
        null,
        2
      )
    );

    const rootFile = writeFile(
      dir,
      'src/root.tsx',
      `import { h, mount } from 'lithent';
import type { Route } from './+types/root';

export const handle = { section: 'root' as const };

export function loader(_args: Route.LoaderArgs) {
  return { siteName: 'Lithent App' };
}

export const ErrorBoundary = mount<Route.ErrorBoundaryProps>(
  () => props => {
    const name: string | undefined = props.loaderData?.siteName;
    return h('div', {}, name || String(props.error));
  }
);

export default mount<Route.ComponentProps>(() => props => {
  const site: string = props.loaderData.siteName;
  return h('main', {}, site);
});
`
    );

    writeFile(
      dir,
      'src/routes/_index.tsx',
      `import { h, mount } from 'lithent';
import { data, redirect } from '@lithent/router';
import type { Route } from './+types/_index';

export async function loader(_args: Route.LoaderArgs) {
  return data({ welcome: 'hi' }, { status: 200 });
}

export async function action({ request }: Route.ActionArgs) {
  if (request.method === 'DELETE') return redirect('/bye');
  return data({ created: true }, { status: 201 });
}

export default mount<Route.ComponentProps>(() => props => {
  const msg: string = props.loaderData.welcome;
  const created: boolean | undefined = props.actionData?.created;
  return h('p', {}, msg + String(created));
});
`
    );

    writeFile(
      dir,
      'src/routes/$category.tsx',
      `import { h, mount } from 'lithent';
import type { Route } from './+types/$category';

export const validateSearch = (raw: Record<string, unknown>) => ({
  page: Number(raw.page ?? 1),
});

export async function loader({ params, search }: Route.LoaderArgs) {
  const cat: string = params.category;
  const page: number = search.page;
  return { cat, page };
}

export function meta({ data, params, matches }: Route.MetaArgs) {
  const rootSite: string = matches[0].data.siteName;
  const cat: string = params.category;
  return [{ title: \`\${data.cat}:\${data.page} - \${rootSite} (\${cat})\` }];
}

export default mount<Route.ComponentProps>(() => props => {
  const p: number = props.search.page;
  const rootSite: string = props.matches[0].data.siteName;
  return h('section', {}, \`\${props.loaderData.cat}-\${p}-\${rootSite}\`);
});
`
    );

    writeFile(
      dir,
      'src/routes/$category.$slug.tsx',
      `import { h, mount } from 'lithent';
import type { Route } from './+types/$category.$slug';

export async function loader({ params }: Route.LoaderArgs) {
  return { serverOnly: \`\${params.category}/\${params.slug}\` };
}

export async function clientLoader({
  params,
  serverLoader,
}: Route.ClientLoaderArgs) {
  const fromServer = await serverLoader();
  const s: string = fromServer.serverOnly;
  return { hydrated: s, slug: params.slug };
}
clientLoader.hydrate = true as const;

export async function action({ params }: Route.ActionArgs) {
  return { updatedSlug: params.slug };
}

export async function clientAction({
  params,
  serverAction,
}: Route.ClientActionArgs) {
  const res = await serverAction();
  const slug: string = res.updatedSlug;
  return { clientDone: slug + params.category };
}

export const middleware = [
  async ({ params, context }: Route.MiddlewareArgs, next: () => Promise<Response>) => {
    const _slug: string = params.slug;
    void _slug;
    void context;
    return next();
  },
];

export const clientMiddleware = [
  async ({ params, context }: Route.ClientMiddlewareArgs, next: () => Promise<void>) => {
    const _cat: string = params.category;
    void _cat;
    void context;
    await next();
  },
];

export function shouldRevalidate({
  currentParams,
  nextParams,
  defaultShouldRevalidate,
}: Route.ShouldRevalidateFunctionArgs): boolean {
  const _prev: string = currentParams.slug;
  const _next: string = nextParams.slug;
  return _prev !== _next || defaultShouldRevalidate;
}

export const ErrorBoundary = mount<Route.ErrorBoundaryProps>(() => props => {
  const slug: string = props.params.slug;
  const hydrated: string | undefined = props.loaderData?.hydrated;
  return h('p', {}, slug + (hydrated || ''));
});

export function meta({ data, matches }: Route.MetaArgs) {
  const catData: { cat: string; page: number } = matches[1].data;
  return [{ title: \`\${data.hydrated} in \${catData.cat}\` }];
}

export default mount<Route.ComponentProps>(() => props => {
  const hydrated: string = props.loaderData.hydrated;
  const act = props.actionData;
  const info: string = act
    ? 'clientDone' in act
      ? act.clientDone
      : act.updatedSlug
    : '';
  return h('article', {}, hydrated + info);
});
`
    );

    writeFile(
      dir,
      'src/routes/docs.tsx',
      `import { h, mount } from 'lithent';
import type { StandardSchema } from '@lithent/router';
import type { Route } from './+types/docs';

export const validateSearch: StandardSchema<{ tab: 'api' | 'guide' }> = {
  '~standard': {
    validate: () => ({ value: { tab: 'api' } }),
  },
};

export function loader({ params, search }: Route.LoaderArgs) {
  const lang: string | undefined = params.lang;
  const splat: string = params['*'];
  const tab: 'api' | 'guide' = search.tab;
  return { kind: 'server' as const, lang, splat, tab };
}

export function clientLoader({ params }: Route.ClientLoaderArgs) {
  return { kind: 'client' as const, splat: params['*'] };
}

export default mount<Route.ComponentProps>(() => props => {
  // Without clientLoader.hydrate = true, loaderData is the union of loader | clientLoader
  const label =
    props.loaderData.kind === 'server'
      ? props.loaderData.tab
      : props.loaderData.splat;
  return h('div', {}, label);
});
`
    );

    writeFile(
      dir,
      'src/routes/shared.tsx',
      `import { h, mount } from 'lithent';
import type { Route } from './+types/shared';

export function loader({ params }: Route.LoaderArgs) {
  const val: string = 'a' in params ? params.a : params.b;
  return { val };
}

export default mount<Route.ComponentProps>(() => props =>
  h('span', {}, props.loaderData.val)
);
`
    );

    writeFile(dir, 'src/routes/legal.mdx', '# Legal\n');

    const entries = [
      index('routes/_index.tsx'),
      route(':category', 'routes/$category.tsx', [
        route(':slug', 'routes/$category.$slug.tsx'),
      ]),
      route(':lang?/docs/*', 'routes/docs.tsx'),
      route('first/:a', 'routes/shared.tsx', { id: 'shared-a' }),
      route('second/:b', 'routes/shared.tsx', { id: 'shared-b' }),
      route(':lang?/about', 'routes/legal.mdx', { id: 'about' }),
      route('legal', 'routes/legal.mdx'),
    ];

    const first = generateRouteTypes({
      root: dir,
      appDir: join(dir, 'src'),
      rootFile,
      entries,
    });

    expect(first.files).toHaveLength(8);
    expect(first.written).toHaveLength(8);
    expect(first.removed).toHaveLength(0);

    // Idempotency: running again with unchanged routes writes 0 files
    const second = generateRouteTypes({
      root: dir,
      appDir: join(dir, 'src'),
      rootFile,
      entries,
    });
    expect(second.written).toHaveLength(0);
    expect(second.removed).toHaveLength(0);

    // Non-TS route (.mdx) emits safe empty RouteModule instead of importing .mdx
    const mdxDts = readFileSync(
      join(dir, DEFAULT_TYPEGEN_DIR, 'src/routes/+types/legal.d.ts'),
      'utf8'
    );
    expect(mdxDts).toContain('type RouteModule = Record<never, never>;');
    expect(mdxDts).not.toContain('legal.mdx');

    writeFile(
      dir,
      'src/links.ts',
      `import { href } from '@lithent/router';
import type { Route } from './routes/+types/_index';
import type { FormProps } from '@lithent/router';
const native: FormProps = {reloadDocument:true,method:'POST'};
const spa: FormProps = {method:'delete'};
// @ts-expect-error a native form cannot send DELETE
const invalidNative: FormProps = {reloadDocument:true,method:'delete'};
export const headers = (args: Route.HeadersArgs): Headers => args.parentHeaders;
href('/');
href('/legal');
href('/:category/:slug', {category:'c', slug:'s'});
href('/:lang?/docs/*', {'*':'a/b'});
href('/:lang?/about');
href('/:lang?/about', {lang:'ja'});
href('/first/:a', {a:'one'});
href('/second/:b', {b:'two'});
// @ts-expect-error unknown path
href('/legla');
// @ts-expect-error missing inherited param
href('/:category/:slug', {slug:'s'});
// @ts-expect-error missing params
href('/:category');
// @ts-expect-error wrong type
href('/:lang?/about', {lang:4});
// @ts-expect-error required splat
href('/:lang?/docs/*', {lang:'ko'});
// @ts-expect-error extraneous params
href('/legal', {id:'one'});
`
    );
    // Positive strict tsc --noEmit must pass cleanly
    const ok = spawnSync(
      tscBin,
      ['--noEmit', '-p', join(dir, 'tsconfig.json')],
      {
        encoding: 'utf8',
      }
    );
    expect(ok.status, ok.stdout + ok.stderr).toBe(0);

    // Negative controls: nonexistent param, optional :lang? as required string,
    // and nonexistent loaderData property must all fail strict tsc
    writeFile(
      dir,
      'src/routes/bad-checks.tsx',
      `import type { Route as CatRoute } from './+types/$category';
import type { Route as DocsRoute } from './+types/docs';
import type { Route as SlugRoute } from './+types/$category.$slug';

export const checkParam = (args: CatRoute.LoaderArgs) =>
  args.params.nonexistent;
export const checkOpt = (args: DocsRoute.LoaderArgs): string =>
  args.params.lang;
export const checkData = (props: SlugRoute.ComponentProps) =>
  props.loaderData.missingField;
`
    );
    const bad = spawnSync(
      tscBin,
      ['--noEmit', '-p', join(dir, 'tsconfig.json')],
      { encoding: 'utf8' }
    );
    expect(bad.status).not.toBe(0);
    const badOut = bad.stdout + bad.stderr;
    expect(badOut).toContain('nonexistent');
    expect(badOut).toContain('string | undefined');
    expect(badOut).toContain('missingField');
    unlinkSync(join(dir, 'src/routes/bad-checks.tsx'));

    // Stale pruning: removing a route deletes its generated .d.ts
    const pruned = generateRouteTypes({
      root: dir,
      appDir: join(dir, 'src'),
      rootFile,
      entries: entries.slice(0, 2),
    });
    expect(
      readFileSync(join(dir, DEFAULT_TYPEGEN_DIR, '+register.d.ts'), 'utf8')
    ).not.toContain('/legal');
    expect(pruned.removed.length).toBeGreaterThanOrEqual(3);
    expect(
      existsSync(join(dir, DEFAULT_TYPEGEN_DIR, 'src/routes/+types/docs.d.ts'))
    ).toBe(false);
    expect(
      existsSync(
        join(dir, DEFAULT_TYPEGEN_DIR, 'src/routes/+types/$category.d.ts')
      )
    ).toBe(true);
  }, 30_000);

  it('integrates with @lithent/router/vite on build, respects typegen: false, and updates/prunes in dev server', async () => {
    const dir = makeTemp('lithent-typegen-vite-');
    const alias = {
      '@lithent/router/routes': resolve(__dirname, '../routes.ts'),
      '@lithent/router/fs-routes': resolve(__dirname, '../fs-routes.ts'),
    };

    writeFile(dir, 'src/root.tsx', 'export default () => null;\n');
    writeFile(
      dir,
      'src/routes.ts',
      "import { flatRoutes } from '@lithent/router/fs-routes';\nexport default flatRoutes();\n"
    );
    writeFile(dir, 'src/routes/_index.tsx', 'export default () => null;\n');
    writeFile(dir, 'src/routes/$id.tsx', 'export default () => null;\n');
    writeFile(
      dir,
      'src/entry.ts',
      `import routes from '${ROUTES_MODULE}';\nexport default routes;\n`
    );

    // typegen: false writes nothing
    await build({
      root: dir,
      configFile: false,
      logLevel: 'silent',
      resolve: { alias },
      plugins: [lithentRouter({ typegen: false })],
      build: {
        outDir: 'dist/off',
        rollupOptions: { input: join(dir, 'src/entry.ts') },
      },
    });
    expect(existsSync(join(dir, DEFAULT_TYPEGEN_DIR))).toBe(false);

    // Default (typegen: true) generates +types on build
    await build({
      root: dir,
      configFile: false,
      logLevel: 'silent',
      resolve: { alias },
      plugins: [lithentRouter()],
      build: {
        outDir: 'dist/on',
        rollupOptions: { input: join(dir, 'src/entry.ts') },
      },
    });
    expect(
      existsSync(join(dir, DEFAULT_TYPEGEN_DIR, 'src/+types/root.d.ts'))
    ).toBe(true);
    expect(
      readFileSync(join(dir, DEFAULT_TYPEGEN_DIR, '+register.d.ts'), 'utf8')
    ).toContain('"/:id"');
    const idDts = readFileSync(
      join(dir, DEFAULT_TYPEGEN_DIR, 'src/routes/+types/$id.d.ts'),
      'utf8'
    );
    expect(idDts).toContain('type Params = { "id": string };');

    // Dev server: add a route -> generates new +types; unlink -> prunes stale +types
    const server = await createServer({
      root: dir,
      configFile: false,
      logLevel: 'silent',
      resolve: { alias },
      plugins: [lithentRouter()],
    });
    try {
      await server.pluginContainer.buildStart({});
      const waitFor = async (check: () => boolean, timeoutMs = 4000) => {
        const start = Date.now();
        while (!check()) {
          if (Date.now() - start > timeoutMs) {
            throw new Error('Timed out waiting for typegen watcher update');
          }
          await new Promise(r => setTimeout(r, 30));
        }
      };

      const addedRoute = writeFile(
        dir,
        'src/routes/posts.$postId.ts',
        'export const loader = () => new Response("hello");\n'
      );
      server.watcher.emit('add', addedRoute);
      const addedDts = join(
        dir,
        DEFAULT_TYPEGEN_DIR,
        'src/routes/+types/posts.$postId.d.ts'
      );
      await waitFor(() => existsSync(addedDts));
      const registry = join(dir, DEFAULT_TYPEGEN_DIR, '+register.d.ts');
      expect(readFileSync(registry, 'utf8')).toContain('"/posts/:postId"');
      expect(readFileSync(addedDts, 'utf8')).toContain(
        'type Params = { "postId": string };'
      );

      unlinkSync(addedRoute);
      server.watcher.emit('unlink', addedRoute);
      await waitFor(() => !existsSync(addedDts));
      expect(existsSync(addedDts)).toBe(false);
      expect(readFileSync(registry, 'utf8')).not.toContain('"/posts/:postId"');
    } finally {
      await server.close();
    }
  });

  it('runs standalone via runTypegenCli and the lithent-router CLI binary', async () => {
    const dir = makeTemp('lithent-typegen-cli-');
    writeFile(dir, 'src/root.tsx', 'export default () => null;\n');
    writeFile(
      dir,
      'src/routes.ts',
      `import { index, route } from ${JSON.stringify(resolve(__dirname, '../routes.ts'))};\nexport default [index('routes/home.tsx'), route('users/:userId', 'routes/user.tsx')];\n`
    );
    writeFile(dir, 'src/routes/home.tsx', 'export default () => null;\n');
    writeFile(dir, 'src/routes/user.tsx', 'export default () => null;\n');

    // In-process CLI help & generation
    const logs: string[] = [];
    const helpRes = await runTypegenCli(['--help'], {
      log: msg => logs.push(msg),
    });
    expect(helpRes).toBeNull();
    expect(logs.join('\n')).toContain('lithent-router typegen');

    const res = await runTypegenCli(
      ['typegen', '--root', dir, '--app-dir', 'src', '--out-dir', '.types-out'],
      { log: msg => logs.push(msg) }
    );
    expect(res?.files).toHaveLength(4);
    expect(
      readFileSync(join(dir, '.types-out/src/routes/+types/user.d.ts'), 'utf8')
    ).toContain('type Params = { "userId": string };');

    // Actual bin script execution (uses built dist/vite.mjs)
    const stdout = execFileSync(
      process.execPath,
      [cliBin, 'typegen', `--root=${dir}`, '--app-dir=src'],
      { encoding: 'utf8' }
    );
    expect(stdout).toContain('Generated 4 route type file(s)');
    expect(
      existsSync(join(dir, DEFAULT_TYPEGEN_DIR, 'src/routes/+types/user.d.ts'))
    ).toBe(true);

    // Missing or malformed CLI flag values throw explicit errors
    await expect(runTypegenCli(['typegen', '--root'])).rejects.toThrow(
      /Missing value for "--root"/
    );
    await expect(
      runTypegenCli(['typegen', '--app-dir', '--out-dir', '.types-out'])
    ).rejects.toThrow(/Missing value for "--app-dir"/);
    await expect(runTypegenCli(['typegen', '--root='])).rejects.toThrow(
      /Missing value for "--root"/
    );
  });

  it('never deletes user-authored .d.ts files or node_modules when outDir overlaps project source', () => {
    const dir = makeTemp('lithent-typegen-safe-prune-');
    const rootFile = writeFile(
      dir,
      'src/root.tsx',
      'export default () => null;\n'
    );
    writeFile(dir, 'src/routes/home.tsx', 'export default () => null;\n');
    const userEnvDts = writeFile(
      dir,
      'src/vite-env.d.ts',
      '/// <reference types="vite/client" />\n'
    );
    const userPlusTypesDts = writeFile(
      dir,
      'src/src/routes/+types/custom.d.ts',
      'export type Custom = string;\n'
    );
    const staleGeneratedDts = writeFile(
      dir,
      'src/src/routes/+types/removed.d.ts',
      '// Generated by @lithent/router — do not edit manually.\nexport namespace Route {}\n'
    );
    const nodeModulesDts = writeFile(
      dir,
      'src/node_modules/pkg/+types/fake.d.ts',
      '// Generated by @lithent/router — do not edit manually.\n'
    );

    const res = generateRouteTypes({
      root: dir,
      appDir: join(dir, 'src'),
      rootFile,
      entries: [index('routes/home.tsx')],
      outDir: join(dir, 'src'),
    });

    expect(existsSync(userEnvDts)).toBe(true);
    expect(existsSync(userPlusTypesDts)).toBe(true);
    expect(existsSync(nodeModulesDts)).toBe(true);
    expect(existsSync(staleGeneratedDts)).toBe(false);
    expect(res.removed).toContain(staleGeneratedDts);
    const custom = writeFile(
      dir,
      'src/+register.d.ts',
      'export type User = true;'
    );
    expect(() =>
      generateRouteTypes({
        root: dir,
        appDir: join(dir, 'src'),
        rootFile,
        entries: [],
        outDir: 'src',
      })
    ).toThrow('Refusing to overwrite');
    expect(readFileSync(custom, 'utf8')).toBe('export type User = true;');
  });
});
