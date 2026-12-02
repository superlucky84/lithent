// @vitest-environment node
import { afterAll, expect, it } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { matchRoutes } from '../match';
// The directory convention example shown in the router guide (DESIGN §12).
import { featureRoutes } from '../../examples/feature-routes';

const app = mkdtempSync(join(tmpdir(), 'lithent-features-'));
afterAll(() => rmSync(app, { recursive: true, force: true }));
for (const file of [
  'features/page.tsx',
  'features/blog/page.tsx',
  'features/blog/[slug]/page.tsx',
  'features/blog/[slug]/comments/page.tsx',
  'features/account/layout.tsx',
  'features/account/page.tsx',
  'features/account/settings/page.tsx',
  'features/account/settings/Card.tsx',
]) {
  mkdirSync(join(app, file, '..'), { recursive: true });
  writeFileSync(join(app, file), '');
}

it('turns the features folder into nested routes, as the guide shows', () => {
  const config = featureRoutes(app);
  expect(config).toEqual([
    { index: true, file: 'features/page.tsx' },
    {
      path: 'account',
      file: 'features/account/layout.tsx',
      children: [
        { index: true, file: 'features/account/page.tsx' },
        {
          index: true,
          file: 'features/account/settings/page.tsx',
          path: 'settings',
        },
      ],
    },
    { index: true, file: 'features/blog/page.tsx', path: 'blog' },
    { index: true, file: 'features/blog/[slug]/page.tsx', path: 'blog/:slug' },
    {
      index: true,
      file: 'features/blog/[slug]/comments/page.tsx',
      path: 'blog/:slug/comments',
    },
  ]);

  const files = (url: string) =>
    matchRoutes(config, url)?.map(match => match.route.file) ?? null;
  expect(files('/')).toEqual(['features/page.tsx']);
  expect(files('/blog/hello')).toEqual(['features/blog/[slug]/page.tsx']);
  expect(matchRoutes(config, '/blog/hello/comments')![0].params).toEqual({
    slug: 'hello',
  });
  expect(files('/account')).toEqual([
    'features/account/layout.tsx',
    'features/account/page.tsx',
  ]);
  expect(files('/account/settings')).toEqual([
    'features/account/layout.tsx',
    'features/account/settings/page.tsx',
  ]);
  expect(files('/account/missing')).toBe(null);
});

it('works from routes.ts through the Vite plugin, as the guide shows', async () => {
  const { createServer } = await import('vite');
  const { default: lithentRouter, ROUTES_MODULE } = await import('../vite');
  const { copyFileSync } = await import('node:fs');
  const { resolve } = await import('node:path');
  const project = mkdtempSync(join(tmpdir(), 'lithent-features-app-'));
  try {
    const write = (file: string, text = 'export default () => null;\n') => {
      mkdirSync(join(project, file, '..'), { recursive: true });
      writeFileSync(join(project, file), text);
    };
    write('src/root.tsx');
    write('src/features/page.tsx');
    write('src/features/blog/[slug]/page.tsx');
    copyFileSync(
      resolve(__dirname, '../../examples/feature-routes.ts'),
      join(project, 'src/feature-routes.ts')
    );
    // routes.ts as the guide shows it.
    write(
      'src/routes.ts',
      [
        "import { fileURLToPath } from 'node:url';",
        "import { featureRoutes } from './feature-routes';",
        '',
        "export default featureRoutes(fileURLToPath(new URL('.', import.meta.url)));",
      ].join('\n')
    );
    const server = await createServer({
      root: project,
      configFile: false,
      logLevel: 'silent',
      resolve: {
        alias: { '@lithent/router/routes': resolve(__dirname, '../routes.ts') },
      },
      plugins: [lithentRouter()],
      server: { middlewareMode: true, watch: null },
      appType: 'custom',
    });
    try {
      const [root] = (await server.ssrLoadModule(ROUTES_MODULE)).default;
      expect(
        root.children.map((r: { id: string; path?: string }) => [r.id, r.path])
      ).toEqual([
        ['features/page', undefined],
        ['features/blog/[slug]/page', 'blog/:slug'],
      ]);
    } finally {
      await server.close();
    }
  } finally {
    rmSync(project, { recursive: true, force: true });
  }
}, 60_000);
