import { format } from 'prettier';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync, unlinkSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { runTypegen } from '@lithent/router/vite';
import { openViews } from './app/storage.server.mjs';

const root = import.meta.dirname;
const valid = name =>
  typeof name === 'string' && /^[a-z][a-z0-9-]{0,47}$/.test(name);
export function routeSource(id, name, source) {
  if (!valid(id) || !valid(name) || name === 'views')
    throw new Error('Invalid route or view name');
  return `import { pipe, pipeWithDeps } from 'fp-pack';
import { fTags } from 'lithent/ftags';
import type { WDom } from 'lithent';
import type { Route } from './+types/${name}';
import { load, act } from '../storage.server.mjs';

export function loader() {
  const { deps, canIncrement } = load('${id}');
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
  appRoot = root,
  db,
  generate = runTypegen,
}) {
  const { source } = db.load('demo', id);
  if (source !== reviewed.trim())
    throw new Error('Saved view differs from reviewed source');
  const code = await format(routeSource(id, name, source), {
    parser: 'typescript',
    singleQuote: true,
    trailingComma: 'es5',
  });
  const path = join(appRoot, 'app', 'routes', name + '.tsx');
  writeFileSync(path, code, { flag: 'wx' });
  try {
    await generate({ root: appRoot, appDirectory: 'app' });
  } catch (error) {
    if (readFileSync(path, 'utf8') === code) unlinkSync(path);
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
      run(
        process.execPath,
        '../../../../node_modules/typescript/bin/tsc',
        '--noEmit'
      );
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
