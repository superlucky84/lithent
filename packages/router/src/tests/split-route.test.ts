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

import { createHash } from 'node:crypto';
import { parseAst } from 'vite';
import { stripServerLoader } from '../split-route';

describe('AST route module splitting edge cases (DC-31, #151)', () => {
  it('keeps public namespaces and removes server-only re-exports by name', async () => {
    const chunk = await buildSplitClient(
      `export * as helpers from '../helpers';
       export * as loader from '../private';
       export * as "headers" from '../private';
       export { save as "action" } from '../private';`,
      {
        'src/helpers.ts': "export const label = 'PUBLIC_HELPER'",
        'src/private.ts': "export const save = () => 'PRIVATE_DATA'",
      }
    );
    expect(chunk).toContain('PUBLIC_HELPER');
    expect(chunk).toContain('hasServerLoader');
    expect(chunk).toContain('hasServerAction');
    expect(chunk).not.toContain('PRIVATE_DATA');
  });

  it('rejects uninspectable star exports but strips named server re-exports', async () => {
    const files = {
      'src/policy.ts': `
      export const loader = () => new Response('PRIVATE_BODY');
      export const headers = () => ({ETag:'PRIVATE_POLICY'});
      export const handle = 'PUBLIC_HANDLE';
    `,
    };
    await expect(
      buildSplitClient("export * from '../policy'", files)
    ).rejects.toThrow(/export \*/);
    const chunk = await buildSplitClient(
      "export { loader, headers, handle } from '../policy'",
      files
    );
    expect(chunk).toContain('PUBLIC_HANDLE');
    expect(chunk).toContain('hasServerLoader');
    expect(chunk).not.toContain('PRIVATE_');
  });

  it('removes headers-only imports and component-less resource handlers (#169)', async () => {
    const headersChunk = await buildSplitClient(
      `
      import { secret } from '../policy';
      export function headers() { return {ETag:secret}; }
      export default function Page(){return 'PAGE_OK'}
    `,
      { 'src/policy.ts': "export const secret = 'SERVER_POLICY';" }
    );
    expect(headersChunk).not.toContain('SERVER_POLICY');
    expect(headersChunk).toContain('PAGE_OK');
    const resourceChunk = await buildSplitClient(`
      export const loader = () => new Response('SERVER_GET');
      export const action = () => new Response('SERVER_POST');
    `);
    expect(resourceChunk).not.toContain('SERVER_GET');
    expect(resourceChunk).not.toContain('SERVER_POST');
    expect(resourceChunk).toContain('hasServerLoader');
    expect(resourceChunk).toContain('hasServerAction');
  });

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

  it('tracks lexical scopes so shadowed local variables or params do not keep server imports alive', async () => {
    const chunk = await buildSplitClient(
      `import { db } from '../server-db';
export async function loader() { return db.query(); }
export default function Page() {
  const db = 'LOCAL_CLIENT_VAL';
  const fn = (db) => db + '_PARAM';
  return db + fn('OK');
}
`,
      {
        'src/server-db.ts': `import { readFileSync } from 'node:fs';
export const db = { query: () => typeof readFileSync + 'SERVER_DB_SECRET' };
`,
      }
    );
    expect(chunk).not.toContain('node:fs');
    expect(chunk).not.toContain('SERVER_DB_SECRET');
    expect(chunk).toContain('LOCAL_CLIENT_VAL');
    expect(chunk).toContain('hasServerLoader');
  });

  it('preserves sibling exports in destructured loader declarations and ignores re-exports & import.meta', () => {
    const src = `import { db } from './server-db';
import { makeRoute } from './route-factory';
export { db } from './client-safe';
export const { loader, meta } = makeRoute(db);
export const envMode = import.meta.env;
export default function Page() { return 'UI'; }
`;
    const res = stripServerLoader(src, parseAst);
    expect(res.hasLoader).toBe(true);
    expect(res.code).toContain('export const { meta } = makeRoute(db);');
    expect(res.code).toContain("export { db } from './client-safe';");
    expect(res.code).not.toMatch(/export\s+const\s+\{[^}]*\bloader\b/);

    // Re-exporting `db` from './client-safe' must NOT prevent stripping server-only `import { db } from './server-db'`
    const srcReexportOnly = `import { db } from './server-db';
export { db } from './client-safe';
export async function loader() { return db(); }
export const mode = import.meta.env;
export default function Page() { return 'UI'; }
`;
    const res2 = stripServerLoader(srcReexportOnly, parseAst);
    expect(res2.hasLoader).toBe(true);
    expect(res2.code).not.toContain('./server-db');
    expect(res2.code).toContain("export { db } from './client-safe';");
    expect(res2.code).toContain('import.meta.env');
  });

  it('prunes mutually recursive server-only helpers, hashes helper edits, and preserves client line numbers', () => {
    const hash = (s: string) =>
      createHash('sha1').update(s).digest('hex').slice(0, 16);

    const makeSource = (
      secret: string
    ) => `import { readFileSync } from 'node:fs';
function ping(n) {
  return n > 0 ? pong(n - 1) : typeof readFileSync + '${secret}';
}
function pong(n) {
  return ping(n);
}
const loadData = () => ping(2);
export { loadData as loader };
export default function Page() {
  return 'LINE_ALIGNED';
}
`;
    const srcA = makeSource('SECRET_V1');
    const srcB = makeSource('SECRET_V2');
    const resA = stripServerLoader(srcA, parseAst, { hash });
    const resB = stripServerLoader(srcB, parseAst, { hash });

    expect(resA.hasLoader).toBe(true);
    expect(resA.code).not.toContain('node:fs');
    expect(resA.code).not.toContain('SECRET_V1');
    expect(resA.code).not.toContain('function ping');
    expect(resA.code).not.toContain('function pong');
    expect(resA.code).toContain('hasServerLoader = true');

    // Editing a loader-only helper changes the dev HDR hash
    expect(resA.loaderSource).not.toBe(resB.loaderSource);
    expect(resA.code).not.toBe(resB.code);

    // Editing only a server-only import path also changes the dev HDR hash
    const imp1 = stripServerLoader(
      `import { query } from './db-v1';\nexport async function loader() { return query(); }\nexport default () => null;\n`,
      parseAst,
      { hash }
    );
    const imp2 = stripServerLoader(
      `import { query } from './db-v2';\nexport async function loader() { return query(); }\nexport default () => null;\n`,
      parseAst,
      { hash }
    );
    expect(imp1.loaderSource).not.toBe(imp2.loaderSource);
    expect(imp1.code).not.toBe(imp2.code);

    // Client code stays on the exact original line number
    const origLine = srcA
      .split('\n')
      .findIndex(l => l.includes('export default function Page'));
    const outLine = resA.code
      .split('\n')
      .findIndex(l => l.includes('export default function Page'));
    expect(outLine).toBe(origLine);
  });

  it('strips server action exports (alone or with loader) and prunes server-only helpers shared by them (#149)', () => {
    const actionOnly = `import { writeFileSync } from 'node:fs';
const save = v => writeFileSync('/tmp/x', v);
export async function action({ request }) {
  save(await request.text());
  return { ok: true };
}
export default function Page() { return 'UI'; }
`;
    const res1 = stripServerLoader(actionOnly, parseAst);
    expect(res1.hasLoader).toBe(false);
    expect(res1.hasAction).toBe(true);
    expect(res1.code).not.toContain('node:fs');
    expect(res1.code).not.toContain('writeFileSync');
    expect(res1.code).not.toContain('const save');
    expect(res1.code).not.toContain('hasServerLoader');
    expect(res1.code).toContain('export const hasServerAction = true;');
    expect(res1.code).toContain('export default function Page');

    const both = `import { db, clientUtil } from './shared';
import { secret } from './server-secret';
const query = () => db(secret);
export const loader = () => query();
export const action = () => query();
export const clientAction = ({ serverAction }) => serverAction();
export default function Page() { return clientUtil(); }
`;
    const res2 = stripServerLoader(both, parseAst);
    expect(res2.hasLoader).toBe(true);
    expect(res2.hasAction).toBe(true);
    expect(res2.code).not.toContain('./server-secret');
    expect(res2.code).not.toContain('const query');
    expect(res2.code).toContain("import { clientUtil } from './shared';");
    expect(res2.code).toContain('export const clientAction');
    expect(res2.code).toContain('export const hasServerLoader = true;');
    expect(res2.code).toContain('export const hasServerAction = true;');
  });

  it('strips server middleware exports and their exclusive imports while keeping clientMiddleware (#163)', () => {
    const src = `import { readFileSync } from 'node:fs';
import { verifyJwt, clientHelper } from './auth';
const checkAuth = req => verifyJwt(req, readFileSync('/etc/key'));
export const middleware = [
  async ({ request }, next) => {
    checkAuth(request);
    return next();
  },
];
export const clientMiddleware = [
  async (_args, next) => {
    clientHelper();
    await next();
  },
];
export default function Page() { return 'UI'; }
`;
    const res = stripServerLoader(src, parseAst);
    expect(res.hasLoader).toBe(false);
    expect(res.hasAction).toBe(false);
    expect(res.hasMiddleware).toBe(true);
    expect(res.code).not.toContain('node:fs');
    expect(res.code).not.toContain('verifyJwt');
    expect(res.code).not.toContain('checkAuth');
    expect(res.code).not.toContain('export const middleware');
    expect(res.code).toContain("import { clientHelper } from './auth';");
    expect(res.code).toContain('export const clientMiddleware');
    expect(res.code).toContain('export default function Page');
  });
});

it('preserves HydrateFallback while splitting the server loader', async () => {
  const code = await buildSplitClient(`
    export function loader() { return 'SERVER_ONLY_VALUE'; }
    export function HydrateFallback() { return 'CLIENT_WAIT_VIEW'; }
    export default function Page() { return null; }
  `);
  expect(code).toContain('HydrateFallback');
  expect(code).toContain('CLIENT_WAIT_VIEW');
  expect(code).not.toContain('SERVER_ONLY_VALUE');
});

it('strips @lithent/router/fp server pipelines, pipeWithDeps, and *.server DB calls from client output (Phase 9)', () => {
  const src = `import { pipeAsyncSideEffect, pipeWithDeps, runPipeResult } from 'fp-pack';
import { guardRedirect, guardStatus, parseSearchStep } from '@lithent/router/fp';
import { queryOrders, mutateOrder } from './orders.server';
import { formatOrderBadge } from './format';

const requireSession = args => !args.request.headers.get('cookie');

export const loader = args =>
  pipeAsyncSideEffect(
    args,
    parseSearchStep(raw => ({ q: String(raw.q ?? '') })),
    guardRedirect(requireSession, '/login'),
    pipeWithDeps(async (ctx, deps) => deps.query(ctx.search.q))({
      query: queryOrders,
    })
  ).then(runPipeResult);

export const action = args =>
  pipeAsyncSideEffect(
    args,
    guardStatus(requireSession, 403),
    async () => mutateOrder()
  ).then(runPipeResult);

export default function OrdersPage() {
  return formatOrderBadge('CLIENT_SAFE_BADGE');
}
`;
  const res = stripServerLoader(src, parseAst);
  expect(res.hasLoader).toBe(true);
  expect(res.hasAction).toBe(true);
  expect(res.code).not.toContain('./orders.server');
  expect(res.code).not.toContain('queryOrders');
  expect(res.code).not.toContain('mutateOrder');
  expect(res.code).not.toContain('@lithent/router/fp');
  expect(res.code).not.toContain('pipeAsyncSideEffect');
  expect(res.code).not.toContain('pipeWithDeps');
  expect(res.code).not.toContain('requireSession');
  expect(res.code).toContain("import { formatOrderBadge } from './format';");
  expect(res.code).toContain('CLIENT_SAFE_BADGE');
});
