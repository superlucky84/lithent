import { describe, expect, it } from 'vitest';
import { build } from 'vite';
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import lithentRouter from '../vite';

const buildSplitClient = async (
  routeCode: string,
  extraFiles: Record<string, string> = {}
) => {
  const dir = mkdtempSync(join(tmpdir(), 'lithent-split-edge-'));
  try {
    mkdirSync(join(dir, 'src/routes'), { recursive: true });
    writeFileSync(
      join(dir, 'src/routes.ts'),
      `export default [{ path: '/', file: 'routes/page.tsx' }];\n`
    );
    writeFileSync(
      join(dir, 'src/root.tsx'),
      `export default function Root() { return null; }\n`
    );
    for (const [rel, content] of Object.entries(extraFiles)) {
      writeFileSync(join(dir, rel), content);
    }
    writeFileSync(join(dir, 'src/routes/page.tsx'), routeCode);
    writeFileSync(
      join(dir, 'src/entry.ts'),
      `import routes from 'virtual:lithent-router/routes';
(globalThis as Record<string, unknown>).__routes = routes;
`
    );
    const outDir = join(dir, 'dist');
    await build({
      root: dir,
      logLevel: 'silent',
      plugins: [lithentRouter({ serverLoaders: true })],
      build: {
        outDir,
        minify: false,
        rollupOptions: { input: join(dir, 'src/entry.ts') },
      },
    });
    const manifest = JSON.parse(
      readFileSync(join(outDir, 'lithent-router-manifest.json'), 'utf8')
    );
    return readFileSync(join(outDir, manifest['routes/page'].file), 'utf8');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
};

describe('AST route module splitting edge cases (DC-31, #151)', () => {
  it('strips export async function loader() and its transitive server-only helpers', async () => {
    const chunk = await buildSplitClient(
      `import { readFileSync } from 'node:fs';
function inner() { return typeof readFileSync + 'INNER_SECRET'; }
function outer() { return inner() + 'OUTER_SECRET'; }
export async function loader() { return outer(); }
export default function Page() { return 'SAFE_UI'; }
`
    );
    expect(chunk).not.toContain('node:fs');
    expect(chunk).not.toContain('INNER_SECRET');
    expect(chunk).not.toContain('OUTER_SECRET');
    expect(chunk).toContain('hasServerLoader');
    expect(chunk).toContain('SAFE_UI');
  });

  it('strips aliased export { loadData as loader } and keeps sibling exports intact', async () => {
    const chunk = await buildSplitClient(
      `import { readFileSync } from 'node:fs';
import { kept, dropped } from '../mixed';
const loadData = () => typeof readFileSync + dropped();
const meta = () => [{ title: kept() }];
export { loadData as loader, meta };
export default function Page() { return kept(); }
`,
      {
        'src/mixed.ts': `export const kept = () => 'KEPT_VAL';
export const dropped = () => 'DROPPED_SECRET';
`,
      }
    );
    expect(chunk).not.toContain('node:fs');
    expect(chunk).not.toContain('DROPPED_SECRET');
    expect(chunk).toContain('KEPT_VAL');
    expect(chunk).toContain('hasServerLoader');
  });

  it('strips re-exported loader (`export { loader } from ...`) without breaking other re-exports', async () => {
    const chunk = await buildSplitClient(
      `export { loader } from '../server-only';
export { sharedTitle } from '../shared-meta';
export default function Page() { return 'UI_ONLY'; }
`,
      {
        'src/server-only.ts': `import { readFileSync } from 'node:fs';
export const loader = () => typeof readFileSync + 'REEXPORT_SECRET';
`,
        'src/shared-meta.ts': `export const sharedTitle = 'SHARED_TITLE';\n`,
      }
    );
    expect(chunk).not.toContain('REEXPORT_SECRET');
    expect(chunk).not.toContain('node:fs');
    expect(chunk).toContain('SHARED_TITLE');
    expect(chunk).toContain('hasServerLoader');
  });

  it('leaves modules without a loader export untouched and without hasServerLoader', async () => {
    const chunk = await buildSplitClient(
      `export const handle = { section: 'about' };
export default function About() { return 'ABOUT_PAGE'; }
`
    );
    expect(chunk).not.toContain('hasServerLoader');
    expect(chunk).toContain('ABOUT_PAGE');
  });
});
