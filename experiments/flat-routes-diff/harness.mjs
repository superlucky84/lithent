// Differential check: React Router's flatRoutes (8.5.3) vs @lithent/router's,
// on random route folders. Ours runs on the whole tree; React Router on the
// same tree without the files directly in the routes directory that are not
// route modules, which only ours leaves out (DC-22). Usage: node harness.mjs <rr-fs-routes.mjs> <fs-routes.mjs> <work dir> <runs> <seed>
import { mkdirSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
const [rrPath, ourPath, work, runs = '2000', seedArg = '1'] = process.argv.slice(2);
const rr = await import(pathToFileURL(rrPath).href);
const ours = await import(pathToFileURL(ourPath).href);

let seed = Number(seedArg);
const random = () => ((seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648);
const pick = list => list[Math.floor(random() * list.length)];
const TOKENS = ['_index', 'about', 'concerts', '$city', '$', '_auth', 'login', '($lang)', '(opt)', '[.]x', 'x_', 'concerts_',
  'mine', 'files', 'a', 'b', '_layout', '$id', '[sitemap.xml]', 'x[_]y', '_', '[_]a', 'b_', '($id)', '([x])', 'a[$]b', 'trending'];
const EXTS = ['.tsx', '.tsx', '.ts', '.jsx', '.js', '.css', '.md', '.mdx'];
const name = () => (random() < 0.01 ? '[*].' : '') + Array.from({ length: 1 + Math.floor(random() * 4) }, () => pick(TOKENS)).join('.');
const IGNORES = [[], [], ['**/*.css'], ['**/*.test.*', '**/*.css'], ['routes/a*'], ['**/_*'], ['**/{about,mine}.*']];

const capture = async fn => {
  const messages = [];
  const error = console.error;
  console.error = m => messages.push(String(m));
  try { return { value: JSON.parse(JSON.stringify(await fn())), messages }; }
  catch (e) { return { thrown: String(e.message).split('\n')[0], messages }; }
  finally { console.error = error; }
};

const reasons = {};
let same = 0, bothThrew = 0, collisions = 0, routesSeen = 0;
for (let run = 0; run < Number(runs); run++) {
  const app = join(work, 'app');
  rmSync(work, { recursive: true, force: true });
  const rootDirectory = pick(['routes', 'routes', 'pages']);
  mkdirSync(join(app, rootDirectory), { recursive: true });
  writeFileSync(join(app, 'root.tsx'), '');
  const count = 1 + Math.floor(random() * 12);
  for (let i = 0; i < count; i++) {
    const kind = random();
    const base = join(app, rootDirectory, name());
    try {
      if (kind < 0.7) writeFileSync(base + pick(EXTS), '');
      else if (kind < 0.75) writeFileSync(join(app, rootDirectory, '.' + name() + '.tsx'), '');
      else {
        mkdirSync(base, { recursive: true });
        const inner = random();
        if (inner < 0.5) writeFileSync(join(base, 'route' + pick(EXTS)), '');
        else if (inner < 0.7) writeFileSync(join(base, 'index' + pick(EXTS)), '');
        else if (inner < 0.85) { writeFileSync(join(base, 'route.tsx'), ''); writeFileSync(join(base, 'index.ts'), ''); }
        if (random() < 0.5) writeFileSync(join(base, 'helper.ts'), '');
      }
    } catch { /* a name the file system refuses */ }
  }
  const options = { rootDirectory, ignoredRouteFiles: pick(IGNORES) };
  globalThis.__reactRouterAppDirectory = app;
  globalThis.__lithentRouterAppDirectory = app;
  const b = await capture(() => ours.flatRoutes(options));
  const routesDir = join(app, rootDirectory);
  for (const entry of readdirSync(routesDir, { withFileTypes: true })) {
    if (entry.isFile() && !/\.(js|jsx|ts|tsx|md|mdx)$/.test(entry.name)) {
      rmSync(join(routesDir, entry.name));
    }
  }
  const a = await capture(() => rr.flatRoutes(options));
  if (a.thrown || b.thrown) {
    if (a.thrown && b.thrown && a.thrown === b.thrown) { bothThrew++; reasons[a.thrown.slice(0,60)+' || '+b.thrown.slice(0,60)] = (reasons[a.thrown.slice(0,60)+' || '+b.thrown.slice(0,60)]||0)+1; continue; }
    console.log('MISMATCH (throw)', run, { rr: a.thrown, ours: b.thrown }); process.exit(1);
  }
  const x = JSON.stringify(a.value), y = JSON.stringify(b.value);
  if (x !== y || a.messages.length !== b.messages.length) {
    console.log('MISMATCH', run, options);
    console.log('rr  ', x, a.messages.length);
    console.log('ours', y, b.messages.length);
    process.exit(1);
  }
  same++; collisions += a.messages.length; routesSeen += (x.match(/"id"/g) || []).length;
}
console.log(Object.entries(reasons).sort((a,b)=>b[1]-a[1]).slice(0,8));
console.log(JSON.stringify({ runs: Number(runs), same, bothThrew, collisions, routesSeen }));
