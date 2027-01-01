import { checkRoute } from './check-route.mjs';
import ts from 'typescript';
import { format } from 'prettier';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTypegen } from '@lithent/router/vite';
import { openViews } from './app/storage.server.mjs';

const root = import.meta.dirname;
const valid = name =>
  typeof name === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(name);
// Read the sandbox's named imports without loading browser modules in Node.
function viewImports(source) {
  const parse = text =>
    ts.createSourceFile('view.ts', text, ts.ScriptTarget.Latest);
  const used = new Set(['pipe', 'pipeWithDeps']);
  function visit(node) {
    if (ts.isIdentifier(node)) used.add(node.text);
    ts.forEachChild(node, visit);
  }
  visit(parse('(' + source + '\n)'));
  const imports = [];
  for (const file of ['fpSymbols', 'symbols']) {
    const runtime = readFileSync(
      new URL('../../../../live/src/runtime/' + file + '.ts', import.meta.url),
      'utf8'
    );
    for (const stmt of parse(runtime).statements) {
      if (!ts.isImportDeclaration(stmt)) continue;
      const module = stmt.moduleSpecifier.text;
      if (module.startsWith('.') || module.startsWith('@/')) continue;
      const names = stmt.importClause.namedBindings.elements
        .map(e => e.name.text)
        .filter(n => used.has(n));
      if (names.length)
        imports.push(`import { ${names.join(', ')} } from '${module}';`);
    }
  }
  return imports.join('\n');
}
export function routeSource(id, name, source, styles) {
  if (!valid(id) || !valid(name) || name === 'views')
    throw new Error('Invalid route or view name');
  const styleImport =
    Array.isArray(styles) &&
    styles.some(css => typeof css === 'string' && css.trim())
      ? `import './${name}.scoped.css';\n`
      : '';
  return `${styleImport}${viewImports(source)}
import type { WDom } from 'lithent';
import type { Route } from './+types/${name}';
import { load, act } from '../storage.server.mjs';

export function loader({ request }: Route.LoaderArgs) {
  const { deps, canIncrement } = load('${id}', request);
  return { deps, canIncrement };
}

export const action = ({ request }: Route.ActionArgs) => act('${id}', request);

type Deps = Route.ComponentProps['loaderData']['deps'];
const view: (input: number, deps: Deps) => WDom = (
${source}
);

export default function Page({ loaderData }: Route.ComponentProps) {
  return <div>
    {pipeWithDeps(pipe)(0, view)(loaderData.deps)}
    {loaderData.canIncrement && <form method="post">
      <button name="operation" value="increment">Add order</button>
    </form>}
  </div>;
}
`;
}

// Only reviewed source can cross the iframe boundary. A database edit alone
// can never introduce executable code into the server or the host application.
export async function promote({
  id,
  name,
  reviewed,
  styles,
  appRoot = root,
  db,
  generate = runTypegen,
  check = checkRoute,
}) {
  const { source } = db.load('demo', id);
  if (source !== reviewed.trim())
    throw new Error('Saved view differs from reviewed source');
  const styleParts = Array.isArray(styles)
    ? styles.filter(css => typeof css === 'string' && css.trim())
    : [];
  const cssText = styleParts.length ? styleParts.join('\n\n') + '\n' : null;
  const code = await format(routeSource(id, name, source, styleParts), {
    parser: 'typescript',
    singleQuote: true,
    trailingComma: 'es5',
  });
  const path = join(appRoot, 'app', 'routes', name + '.tsx');
  const cssPath = cssText
    ? join(appRoot, 'app', 'routes', name + '.scoped.css')
    : null;
  writeFileSync(path, code, { flag: 'wx' });
  if (cssPath && cssText) {
    try {
      writeFileSync(cssPath, cssText, { flag: 'wx' });
    } catch (error) {
      unlinkSync(path);
      throw error;
    }
  }
  const options = { root: appRoot, appDirectory: 'app' };
  try {
    await generate(options);
    const checked = await check(appRoot, path, code);
    if (readFileSync(path, 'utf8') !== code)
      throw new Error('Route changed during promotion');
    if (checked !== code) writeFileSync(path, checked);
  } catch (error) {
    if (existsSync(path) && readFileSync(path, 'utf8') === code) {
      unlinkSync(path);
      if (
        cssPath &&
        cssText &&
        existsSync(cssPath) &&
        readFileSync(cssPath, 'utf8') === cssText
      ) {
        unlinkSync(cssPath);
      }
      try {
        await generate(options);
      } catch (cleanup) {
        throw new AggregateError(
          [error, cleanup],
          error.message + ' (type cleanup failed)'
        );
      }
    }
    throw error;
  }
  return path;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [id, name, file, mode] = process.argv.slice(2);
  if (!file || !valid(id) || !valid(name) || (mode && mode !== '--pr'))
    throw new Error(
      'Usage: node promote.mjs <view> <route> <reviewed-source> [--pr]'
    );
  const run = (command, ...args) =>
    execFileSync(command, args, { cwd: root, encoding: 'utf8' });
  const branch = 'promote/' + name;
  if (mode) {
    if (run('git', 'status', '--porcelain').trim())
      throw new Error('Use a clean checkout');
    if (run('git', 'branch', '--show-current').trim() !== branch)
      throw new Error('Check out ' + branch + ' from main first');
    if (
      run('git', 'rev-parse', 'HEAD') !== run('git', 'rev-parse', 'origin/main')
    )
      throw new Error('Start from origin/main');
  }
  const db = openViews();
  try {
    const path = await promote({
      id,
      name,
      reviewed: readFileSync(file, 'utf8'),
      db,
    });
    console.log(path);
    if (mode) {
      run('git', 'add', '--', path);
      run('git', 'commit', '-m', 'Add reviewed route /' + name, '--', path);
      run('git', 'push', 'origin', 'HEAD:refs/heads/' + branch);
      console.log(
        run(
          'gh',
          'pr',
          'create',
          '--base',
          'main',
          '--head',
          branch,
          '--title',
          'Promote /' + name,
          '--body',
          'Promotes the reviewed pipeline for ' +
            id +
            '. Please check data access and server rendering.'
        )
      );
    }
  } finally {
    db.close();
  }
}
