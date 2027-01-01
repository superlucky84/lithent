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

/**
 * Package symbol manifest matching `lithent/live/runtime` (`symbols.ts`) and
 * `lithent/live/runtime/fp` (`fpSymbols.ts`) without relative monorepo source reads.
 */
export const LIVE_SYMBOL_MANIFEST = [
  ['fp-pack', ['pipe', 'pipeWithDeps']],
  [
    '@lithent/fp',
    [
      'component',
      'withState',
      'withDerived',
      'withActions',
      'withEffect',
      'withGuard',
      'render',
      'defineAction',
    ],
  ],
  [
    'lithent',
    [
      'mount',
      'lmount',
      'h',
      'Fragment',
      'ref',
      'mountCallback',
      'updateCallback',
      'nextTick',
    ],
  ],
  [
    'lithent/helper',
    ['state', 'lstate', 'computed', 'effect', 'store', 'lstore'],
  ],
  ['lithent/ftags', ['fTags', 'fFragment', 'fMount', 'flMount']],
  ['lithent/tag', ['lTag']],
  ['lithent/agent', ['agentAction', 'agentState']],
];

function collectBindingNames(binding, scope) {
  if (!binding) return;
  if (ts.isIdentifier(binding)) {
    scope.add(binding.text);
  } else if (
    ts.isObjectBindingPattern(binding) ||
    ts.isArrayBindingPattern(binding)
  ) {
    for (const el of binding.elements) {
      if (ts.isBindingElement(el)) {
        collectBindingNames(el.name, scope);
      }
    }
  }
}

function collectBlockDeclarations(statements, scope) {
  for (const stmt of statements) {
    if (ts.isVariableStatement(stmt)) {
      for (const decl of stmt.declarationList.declarations) {
        collectBindingNames(decl.name, scope);
      }
    } else if (
      (ts.isFunctionDeclaration(stmt) || ts.isClassDeclaration(stmt)) &&
      stmt.name
    ) {
      scope.add(stmt.name.text);
    }
  }
}

function isNonReferenceIdentifier(node) {
  const parent = node.parent;
  if (!parent) return false;
  if (ts.isPropertyAccessExpression(parent) && parent.name === node)
    return true;
  if (ts.isPropertyAssignment(parent) && parent.name === node) return true;
  if (ts.isMethodDeclaration(parent) && parent.name === node) return true;
  if (
    (ts.isGetAccessorDeclaration(parent) ||
      ts.isSetAccessorDeclaration(parent)) &&
    parent.name === node
  )
    return true;
  if (ts.isPropertyDeclaration(parent) && parent.name === node) return true;
  if (ts.isParameter(parent) && parent.name === node) return true;
  if (ts.isVariableDeclaration(parent) && parent.name === node) return true;
  if (
    ts.isBindingElement(parent) &&
    (parent.name === node || parent.propertyName === node)
  )
    return true;
  if (
    (ts.isFunctionDeclaration(parent) ||
      ts.isFunctionExpression(parent) ||
      ts.isClassDeclaration(parent) ||
      ts.isClassExpression(parent)) &&
    parent.name === node
  )
    return true;
  if (
    (ts.isLabeledStatement(parent) ||
      ts.isBreakStatement(parent) ||
      ts.isContinueStatement(parent)) &&
    parent.label === node
  )
    return true;
  if (ts.isTypeReferenceNode(parent) || ts.isTypeQueryNode(parent)) return true;
  if (ts.isTypeParameterDeclaration(parent) && parent.name === node)
    return true;
  if (ts.isInterfaceDeclaration(parent) || ts.isTypeAliasDeclaration(parent))
    return true;
  return false;
}

/**
 * Extracts only genuinely free value identifiers from a reviewed view expression
 * using lexical scope tracking (ignoring local bindings, parameters, and property names).
 */
export function collectFreeIdentifiers(source) {
  const sf = ts.createSourceFile(
    'view.ts',
    '(' + source + '\n)',
    ts.ScriptTarget.Latest,
    true
  );
  const free = new Set();
  const scopes = [new Set()];
  const isBound = name => scopes.some(scope => scope.has(name));

  function visit(node) {
    if (ts.isTypeNode(node)) return;

    if (ts.isBlock(node)) {
      const scope = new Set();
      collectBlockDeclarations(node.statements, scope);
      scopes.push(scope);
      ts.forEachChild(node, visit);
      scopes.pop();
      return;
    }

    if (
      ts.isArrowFunction(node) ||
      ts.isFunctionExpression(node) ||
      ts.isFunctionDeclaration(node) ||
      ts.isMethodDeclaration(node)
    ) {
      const scope = new Set();
      if ('name' in node && node.name && ts.isIdentifier(node.name)) {
        scope.add(node.name.text);
      }
      for (const param of node.parameters) {
        collectBindingNames(param.name, scope);
      }
      if (node.body && ts.isBlock(node.body)) {
        collectBlockDeclarations(node.body.statements, scope);
      }
      scopes.push(scope);
      ts.forEachChild(node, visit);
      scopes.pop();
      return;
    }

    if (ts.isCatchClause(node)) {
      const scope = new Set();
      if (node.variableDeclaration) {
        collectBindingNames(node.variableDeclaration.name, scope);
      }
      scopes.push(scope);
      ts.forEachChild(node, visit);
      scopes.pop();
      return;
    }

    if (
      ts.isForStatement(node) ||
      ts.isForInStatement(node) ||
      ts.isForOfStatement(node)
    ) {
      const scope = new Set();
      if (node.initializer && ts.isVariableDeclarationList(node.initializer)) {
        for (const decl of node.initializer.declarations) {
          collectBindingNames(decl.name, scope);
        }
      }
      scopes.push(scope);
      ts.forEachChild(node, visit);
      scopes.pop();
      return;
    }

    if (ts.isShorthandPropertyAssignment(node)) {
      if (!isBound(node.name.text)) free.add(node.name.text);
      if (node.objectAssignmentInitializer) {
        visit(node.objectAssignmentInitializer);
      }
      return;
    }

    if (ts.isIdentifier(node)) {
      if (!isNonReferenceIdentifier(node) && !isBound(node.text)) {
        free.add(node.text);
      }
      return;
    }

    ts.forEachChild(node, visit);
  }

  visit(sf);
  return free;
}

export function viewImports(source) {
  const used = collectFreeIdentifiers(source);
  used.add('pipe');
  used.add('pipeWithDeps');
  const imports = [];
  for (const [moduleName, symbols] of LIVE_SYMBOL_MANIFEST) {
    const names = symbols.filter(name => used.has(name));
    if (names.length) {
      imports.push(`import { ${names.join(', ')} } from '${moduleName}';`);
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

export async function runPromoteCli(
  argv,
  {
    run = (command, ...args) =>
      execFileSync(command, args, { cwd: root, encoding: 'utf8' }),
    promoteFn = promote,
    openDb = openViews,
    readFile = file => readFileSync(file, 'utf8'),
    fileExists = existsSync,
    log = console.log,
  } = {}
) {
  const [id, name, file, mode] = argv;
  if (!file || !valid(id) || !valid(name) || (mode && mode !== '--pr'))
    throw new Error(
      'Usage: node promote.mjs <view> <route> <reviewed-source> [--pr]'
    );
  const branch = 'promote/' + name;
  if (mode) {
    if (run('git', 'status', '--porcelain').trim())
      throw new Error('Use a clean checkout');
    if (run('git', 'branch', '--show-current').trim() !== branch)
      throw new Error('Check out ' + branch + ' from main first');
    if (
      run('git', 'rev-parse', 'HEAD').trim() !==
      run('git', 'rev-parse', 'origin/main').trim()
    )
      throw new Error('Start from origin/main');
  }
  const db = openDb();
  try {
    const path = await promoteFn({
      id,
      name,
      reviewed: readFile(file),
      db,
    });
    log(path);
    if (mode) {
      const cssPath = path.replace(/\.tsx$/, '.scoped.css');
      const files = fileExists(cssPath) ? [path, cssPath] : [path];
      run('git', 'add', '--', ...files);
      run('git', 'commit', '-m', 'Add reviewed route /' + name, '--', ...files);
      run('git', 'push', 'origin', 'HEAD:refs/heads/' + branch);
      const prUrl = run(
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
      );
      log(prUrl);
      return { path, files, prUrl };
    }
    return { path, files: [path], prUrl: null };
  } finally {
    db.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  await runPromoteCli(process.argv.slice(2));
}
