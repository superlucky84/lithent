// AST-based route module splitter for `@lithent/router/vite` (DC-31, #151).
// Runs in Vite's `transform` hook (using Rollup/Vite's built-in `this.parse`
// ESTree parser — zero external dependencies) on client route modules when
// `serverLoaders: true`. Strips the `loader` export and any top-level imports
// or declarations reachable only from `loader`, replacing it with
// `export const hasServerLoader = true;` while preserving line numbers.

export type AstNode = {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
};

type ProgramNode = AstNode & {
  type: 'Program';
  body: AstNode[];
};

const NON_CHILD_KEYS = new Set(['type', 'start', 'end', 'loc', 'range', 'raw']);

const isNode = (value: unknown): value is AstNode =>
  !!value &&
  typeof value === 'object' &&
  typeof (value as AstNode).type === 'string';

/** The nodes right below a node, in the order of the source. */
export const childNodes = (node: AstNode): AstNode[] =>
  Object.keys(node)
    .filter(key => !NON_CHILD_KEYS.has(key))
    .flatMap(key => node[key])
    .filter(isNode);

/** Collects binding identifier names introduced by a pattern (id, destructuring, rest, default). */
const collectPatternBindings = (
  node: AstNode | null | undefined,
  out: Set<string>
) => {
  if (!node) return;
  switch (node.type) {
    case 'Identifier':
      out.add(node.name as string);
      break;
    case 'AssignmentPattern':
      collectPatternBindings(node.left as AstNode, out);
      break;
    case 'RestElement':
      collectPatternBindings(node.argument as AstNode, out);
      break;
    case 'ArrayPattern':
      for (const el of (node.elements as (AstNode | null)[]) || []) {
        if (el) collectPatternBindings(el, out);
      }
      break;
    case 'ObjectPattern':
      for (const prop of (node.properties as AstNode[]) || []) {
        if (prop.type === 'RestElement') {
          collectPatternBindings(prop.argument as AstNode, out);
        } else if (prop.type === 'Property') {
          collectPatternBindings(prop.value as AstNode, out);
        }
      }
      break;
  }
};

/** Collects `var` declarations hoisted to a function body (does not descend into nested functions). */
const collectHoistedVars = (
  node: AstNode | null | undefined,
  out: Set<string>
) => {
  if (!node) return;
  if (
    node.type === 'FunctionDeclaration' ||
    node.type === 'FunctionExpression' ||
    node.type === 'ArrowFunctionExpression'
  ) {
    return;
  }
  if (node.type === 'VariableDeclaration' && node.kind === 'var') {
    for (const d of (node.declarations as AstNode[]) || []) {
      collectPatternBindings(d.id as AstNode, out);
    }
    return;
  }
  for (const key of Object.keys(node)) {
    if (NON_CHILD_KEYS.has(key)) continue;
    const child = node[key];
    if (Array.isArray(child)) {
      for (const item of child) {
        if (isNode(item)) collectHoistedVars(item, out);
      }
    } else if (isNode(child)) {
      collectHoistedVars(child, out);
    }
  }
};

/** Collects lexical bindings declared directly in a statement list (block / switch case). */
const collectBlockBindings = (stmts: AstNode[], out: Set<string>) => {
  for (const stmt of stmts) {
    if (stmt.type === 'VariableDeclaration') {
      for (const d of (stmt.declarations as AstNode[]) || []) {
        collectPatternBindings(d.id as AstNode, out);
      }
    } else if (
      (stmt.type === 'FunctionDeclaration' ||
        stmt.type === 'ClassDeclaration') &&
      isNode(stmt.id)
    ) {
      out.add(stmt.id.name as string);
    }
  }
};

/**
 * Collects free (module-level) identifier names referenced inside an AST subtree,
 * tracking lexical scopes (blocks, functions, catch, loops) and skipping
 * non-computed member properties, object keys, `MetaProperty` (`import.meta`),
 * re-exports (`export { x } from '...'`), and binding positions.
 */
const collectRefs = (node: AstNode | null | undefined, out: Set<string>) => {
  if (!node) return;
  const scopes: Set<string>[] = [];

  const isShadowed = (name: string) => {
    for (let i = scopes.length - 1; i >= 0; i--) {
      if (scopes[i].has(name)) return true;
    }
    return false;
  };

  const withScope = (bindings: Set<string>, fn: () => void) => {
    scopes.push(bindings);
    try {
      fn();
    } finally {
      scopes.pop();
    }
  };

  const visit = (n: AstNode) => {
    switch (n.type) {
      case 'Identifier': {
        const name = n.name as string;
        if (!isShadowed(name)) out.add(name);
        return;
      }
      case 'MetaProperty':
        return;
      case 'MemberExpression':
        if (isNode(n.object)) visit(n.object);
        if (n.computed && isNode(n.property)) visit(n.property);
        return;
      case 'Property':
        if (n.computed && isNode(n.key)) visit(n.key);
        if (isNode(n.value)) visit(n.value);
        return;
      case 'MethodDefinition':
      case 'PropertyDefinition':
        if (n.computed && isNode(n.key)) visit(n.key);
        if (isNode(n.value)) visit(n.value);
        return;
      case 'VariableDeclarator':
        if (isNode(n.id)) visitPatternDefaults(n.id);
        if (isNode(n.init)) visit(n.init);
        return;
      case 'BlockStatement': {
        const body = (n.body as AstNode[]) || [];
        const scope = new Set<string>();
        collectBlockBindings(body, scope);
        withScope(scope, () => {
          for (const stmt of body) visit(stmt);
        });
        return;
      }
      case 'SwitchStatement': {
        if (isNode(n.discriminant)) visit(n.discriminant);
        const cases = (n.cases as AstNode[]) || [];
        const scope = new Set<string>();
        for (const c of cases) {
          collectBlockBindings((c.consequent as AstNode[]) || [], scope);
        }
        withScope(scope, () => {
          for (const c of cases) {
            if (isNode(c.test)) visit(c.test);
            for (const s of (c.consequent as AstNode[]) || []) visit(s);
          }
        });
        return;
      }
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression': {
        const scope = new Set<string>();
        if (n.type === 'FunctionExpression' && isNode(n.id)) {
          scope.add(n.id.name as string);
        }
        const params = (n.params as AstNode[]) || [];
        withScope(scope, () => {
          for (const param of params) {
            visitPatternDefaults(param);
            collectPatternBindings(param, scope);
          }
          if (isNode(n.body)) {
            collectHoistedVars(n.body, scope);
            if (n.body.type === 'BlockStatement') {
              const stmts = (n.body.body as AstNode[]) || [];
              collectBlockBindings(stmts, scope);
              for (const s of stmts) visit(s);
            } else {
              visit(n.body);
            }
          }
        });
        return;
      }
      case 'ClassDeclaration':
      case 'ClassExpression': {
        if (isNode(n.superClass)) visit(n.superClass);
        const visitBody = () => {
          if (isNode(n.body)) visit(n.body);
        };
        if (n.type === 'ClassExpression' && isNode(n.id)) {
          withScope(new Set([n.id.name as string]), visitBody);
        } else {
          visitBody();
        }
        return;
      }
      case 'CatchClause': {
        const scope = new Set<string>();
        if (isNode(n.param)) {
          visitPatternDefaults(n.param);
          collectPatternBindings(n.param, scope);
        }
        withScope(scope, () => {
          if (isNode(n.body)) visit(n.body);
        });
        return;
      }
      case 'ForStatement': {
        const scope = new Set<string>();
        if (isNode(n.init) && n.init.type === 'VariableDeclaration') {
          for (const d of (n.init.declarations as AstNode[]) || []) {
            collectPatternBindings(d.id as AstNode, scope);
          }
        }
        withScope(scope, () => {
          if (isNode(n.init)) visit(n.init);
          if (isNode(n.test)) visit(n.test);
          if (isNode(n.update)) visit(n.update);
          if (isNode(n.body)) visit(n.body);
        });
        return;
      }
      case 'ForInStatement':
      case 'ForOfStatement': {
        const scope = new Set<string>();
        if (isNode(n.left) && n.left.type === 'VariableDeclaration') {
          for (const d of (n.left.declarations as AstNode[]) || []) {
            collectPatternBindings(d.id as AstNode, scope);
          }
        }
        if (isNode(n.right)) visit(n.right);
        withScope(scope, () => {
          if (isNode(n.left)) visit(n.left);
          if (isNode(n.body)) visit(n.body);
        });
        return;
      }
      case 'ImportDeclaration':
      case 'ExportAllDeclaration':
      case 'BreakStatement':
      case 'ContinueStatement':
        return;
      case 'ExportNamedDeclaration':
        // Re-exports (`export { a } from './b'`) do not reference local bindings.
        if (n.source) return;
        if (isNode(n.declaration)) visit(n.declaration);
        for (const s of (n.specifiers as AstNode[]) || []) {
          if (isNode(s.local) && !isShadowed(s.local.name as string)) {
            out.add(s.local.name as string);
          }
        }
        return;
      case 'ExportSpecifier':
        if (isNode(n.local) && !isShadowed(n.local.name as string)) {
          out.add(n.local.name as string);
        }
        return;
      case 'LabeledStatement':
        if (isNode(n.body)) visit(n.body);
        return;
    }

    for (const key of Object.keys(n)) {
      if (NON_CHILD_KEYS.has(key)) continue;
      const child = n[key];
      if (Array.isArray(child)) {
        for (const item of child) {
          if (isNode(item)) visit(item);
        }
      } else if (isNode(child)) {
        visit(child);
      }
    }
  };

  const visitPatternDefaults = (pattern: AstNode) => {
    switch (pattern.type) {
      case 'AssignmentPattern':
        if (isNode(pattern.left)) visitPatternDefaults(pattern.left);
        if (isNode(pattern.right)) visit(pattern.right);
        break;
      case 'RestElement':
        if (isNode(pattern.argument)) visitPatternDefaults(pattern.argument);
        break;
      case 'ArrayPattern':
        for (const el of (pattern.elements as (AstNode | null)[]) || []) {
          if (el) visitPatternDefaults(el);
        }
        break;
      case 'ObjectPattern':
        for (const prop of (pattern.properties as AstNode[]) || []) {
          if (prop.type === 'RestElement' && isNode(prop.argument)) {
            visitPatternDefaults(prop.argument);
          } else if (prop.type === 'Property') {
            if (prop.computed && isNode(prop.key)) visit(prop.key);
            if (isNode(prop.value)) visitPatternDefaults(prop.value);
          }
        }
        break;
    }
  };

  visit(node);
};

const countNewlines = (text: string) => {
  let n = 0;
  for (let i = 0; i < text.length; i++) {
    if (text.charCodeAt(i) === 10) n += 1;
  }
  return n;
};

/** Pads a replacement with `\n` so subsequent lines stay at their original line numbers. */
const keepLineCount = (original: string, replacement: string) => {
  const diff = countNewlines(original) - countNewlines(replacement);
  return diff > 0 ? replacement + '\n'.repeat(diff) : replacement;
};

// ESTree uses Identifier for bare names and Literal for quoted ones.
const exportName = (node: AstNode) => (node.name ?? node.value) as string;

const SERVER_EXPORTS = new Set(['loader', 'action', 'middleware', 'headers']);

/** Rewrites a destructuring declarator to omit server-only bindings (`loader`, `action`, `middleware`), preserving siblings. */
const stripServerExportsFromDeclarator = (
  d: AstNode,
  code: string
): { keptText: string | null; strippedSlice: string } => {
  const id = d.id as AstNode;
  const initText = isNode(d.init)
    ? ` = ${code.slice(d.init.start, d.init.end)}`
    : '';

  if (id.type === 'ObjectPattern') {
    const props = (id.properties as AstNode[]) || [];
    const keptProps: string[] = [];
    const stripped: string[] = [];
    for (const p of props) {
      const pNames = new Set<string>();
      collectPatternBindings(
        p.type === 'Property' ? (p.value as AstNode) : p,
        pNames
      );
      if (pNames.size > 0 && [...pNames].every(n => SERVER_EXPORTS.has(n))) {
        stripped.push(code.slice(p.start, p.end));
      } else {
        keptProps.push(code.slice(p.start, p.end));
      }
    }
    if (keptProps.length > 0 && stripped.length > 0) {
      return {
        keptText: `{ ${keptProps.join(', ')} }${initText}`,
        strippedSlice: `${stripped.join(', ')}${initText}`,
      };
    }
  } else if (id.type === 'ArrayPattern') {
    const els = (id.elements as (AstNode | null)[]) || [];
    const keptEls: string[] = [];
    const stripped: string[] = [];
    let hasOther = false;
    for (const el of els) {
      if (!el) {
        keptEls.push('');
        continue;
      }
      const elNames = new Set<string>();
      collectPatternBindings(el, elNames);
      if (elNames.size > 0 && [...elNames].every(n => SERVER_EXPORTS.has(n))) {
        stripped.push(code.slice(el.start, el.end));
        keptEls.push('');
      } else {
        hasOther = true;
        keptEls.push(code.slice(el.start, el.end));
      }
    }
    if (hasOther && stripped.length > 0) {
      return {
        keptText: `[${keptEls.join(', ')}]${initText}`,
        strippedSlice: `${stripped.join(', ')}${initText}`,
      };
    }
  }

  return { keptText: null, strippedSlice: code.slice(d.start, d.end) };
};

type Replacement = { start: number; end: number; text: string };

type PrunableUnit = {
  kind: 'stmt' | 'declarator' | 'importSpec';
  node: AstNode;
  stmt: AstNode;
  bindings: Set<string>;
  refs: Set<string>;
};

export type SplitRouteResult = {
  code: string;
  hasLoader: boolean;
  hasAction: boolean;
  hasMiddleware: boolean;
  hasHeaders: boolean;
  /** Raw source slice(s) of stripped server exports and exclusive helpers, for dev HMR hashing. */
  loaderSource: string;
};

/**
 * Removes `loader`, `action`, `headers`, and `middleware` exports and top-level
 * declarations/imports reachable only from them (taint + mark-and-sweep
 * reachability). Returns `hasLoader: false, hasAction: false,
 * hasMiddleware: false` untouched when none are exported.
 */
export const stripServerLoader = (
  code: string,
  parse: (source: string) => unknown,
  options: { hash?: (loaderSource: string) => string } = {}
): SplitRouteResult => {
  const ast = parse(code) as ProgramNode;
  const body = ast.body || [];

  const removedStatements = new Set<AstNode>();
  const partialReplacements = new Map<AstNode, Replacement[]>();
  const loaderSeedRefs = new Set<string>();
  const keptPartialRefs = new Map<AstNode, Set<string>>();
  const loaderSlices: string[] = [];
  let hasLoader = false;
  let hasAction = false;
  let hasMiddleware = false;
  let hasHeaders = false;

  const markServerExport = (name: string) => {
    if (name === 'loader') hasLoader = true;
    else if (name === 'action') hasAction = true;
    else if (name === 'headers') hasHeaders = true;
    else if (name === 'middleware') hasMiddleware = true;
  };

  // Step 1: remove server-only declarations and re-exports.
  for (const stmt of body) {
    if (stmt.type === 'ExportAllDeclaration') {
      if (!isNode(stmt.exported)) {
        throw new Error(
          '@lithent/router: serverLoaders cannot safely split "export *" in a route module. Use named re-exports instead.'
        );
      }
      const name = exportName(stmt.exported);
      if (SERVER_EXPORTS.has(name)) {
        markServerExport(name);
        removedStatements.add(stmt);
        loaderSlices.push(code.slice(stmt.start, stmt.end));
      }
      continue;
    }
    if (stmt.type !== 'ExportNamedDeclaration') continue;
    const decl = stmt.declaration as AstNode | null;

    if (decl) {
      if (decl.type === 'FunctionDeclaration') {
        const id = decl.id as AstNode | null;
        if (id && SERVER_EXPORTS.has(id.name as string)) {
          markServerExport(id.name as string);
          removedStatements.add(stmt);
          loaderSlices.push(code.slice(stmt.start, stmt.end));
          collectRefs(decl, loaderSeedRefs);
        }
      } else if (decl.type === 'VariableDeclaration') {
        const declarators = decl.declarations as AstNode[];
        let matchedAny = false;
        const keptDeclTexts: string[] = [];
        const keptRefSet = new Set<string>();

        for (const d of declarators) {
          const names = new Set<string>();
          collectPatternBindings(d.id as AstNode, names);
          const hit = [...names].filter(n => SERVER_EXPORTS.has(n));
          if (!hit.length) {
            keptDeclTexts.push(code.slice(d.start, d.end));
            collectRefs(d, keptRefSet);
            continue;
          }
          matchedAny = true;
          hit.forEach(markServerExport);
          if (names.size > hit.length) {
            // Destructured export with client siblings (e.g. `export const { loader, action, meta } = ...`).
            // Preserve sibling bindings and keep `init` live.
            const { keptText, strippedSlice } =
              stripServerExportsFromDeclarator(d, code);
            loaderSlices.push(strippedSlice);
            if (keptText) {
              keptDeclTexts.push(keptText);
              collectRefs(d, keptRefSet);
              continue;
            }
          }
          loaderSlices.push(code.slice(d.start, d.end));
          collectRefs(d, loaderSeedRefs);
        }

        if (matchedAny) {
          if (keptDeclTexts.length === 0) {
            removedStatements.add(stmt);
          } else {
            keptPartialRefs.set(stmt, keptRefSet);
            partialReplacements.set(stmt, [
              {
                start: stmt.start,
                end: stmt.end,
                text: `export ${decl.kind as string} ${keptDeclTexts.join(', ')};`,
              },
            ]);
          }
        }
      }
      continue;
    }

    const specifiers = (stmt.specifiers as AstNode[]) || [];
    const serverSpecs = specifiers.filter(
      s => isNode(s.exported) && SERVER_EXPORTS.has(exportName(s.exported))
    );
    if (serverSpecs.length) {
      for (const s of serverSpecs) {
        markServerExport(exportName(s.exported as AstNode));
        loaderSlices.push(
          stmt.source
            ? `${code.slice(s.start, s.end)} from ${code.slice((stmt.source as AstNode).start, (stmt.source as AstNode).end)}`
            : code.slice(s.start, s.end)
        );
        if (!stmt.source && isNode(s.local)) {
          loaderSeedRefs.add(s.local.name as string);
        }
      }
      if (serverSpecs.length === specifiers.length) {
        removedStatements.add(stmt);
      } else {
        const keptSpecs = specifiers.filter(s => !serverSpecs.includes(s));
        const keptRefSet = new Set<string>();
        if (!stmt.source) {
          for (const s of keptSpecs) collectRefs(s, keptRefSet);
        }
        keptPartialRefs.set(stmt, keptRefSet);
        const fromPart = stmt.source
          ? ` from ${code.slice((stmt.source as AstNode).start, (stmt.source as AstNode).end)}`
          : '';
        partialReplacements.set(stmt, [
          {
            start: stmt.start,
            end: stmt.end,
            text: `export { ${keptSpecs.map(s => code.slice(s.start, s.end)).join(', ')} }${fromPart};`,
          },
        ]);
      }
    }
  }

  if (!hasLoader && !hasAction && !hasMiddleware && !hasHeaders) {
    return {
      code,
      hasLoader: false,
      hasAction: false,
      hasMiddleware: false,
      hasHeaders: false,
      loaderSource: '',
    };
  }

  // Step 2: collect all prunable top-level declaration/import units.
  const units: PrunableUnit[] = [];
  const bindingToUnits = new Map<string, PrunableUnit[]>();

  const registerUnit = (unit: PrunableUnit) => {
    units.push(unit);
    unit.bindings.forEach(name => {
      const list = bindingToUnits.get(name) || [];
      list.push(unit);
      bindingToUnits.set(name, list);
    });
  };

  for (const stmt of body) {
    if (removedStatements.has(stmt) || partialReplacements.has(stmt)) continue;

    if (
      (stmt.type === 'FunctionDeclaration' ||
        stmt.type === 'ClassDeclaration') &&
      isNode(stmt.id)
    ) {
      const refs = new Set<string>();
      collectRefs(stmt, refs);
      registerUnit({
        kind: 'stmt',
        node: stmt,
        stmt,
        bindings: new Set([stmt.id.name as string]),
        refs,
      });
    } else if (stmt.type === 'VariableDeclaration') {
      for (const d of (stmt.declarations as AstNode[]) || []) {
        const bindings = new Set<string>();
        collectPatternBindings(d.id as AstNode, bindings);
        if (!bindings.size) continue;
        const refs = new Set<string>();
        collectRefs(d, refs);
        registerUnit({ kind: 'declarator', node: d, stmt, bindings, refs });
      }
    } else if (stmt.type === 'ImportDeclaration') {
      // Side-effect-only imports (`import './styles.css'`) have 0 specifiers and are never prunable.
      for (const s of (stmt.specifiers as AstNode[]) || []) {
        const local = (s.local as AstNode).name as string;
        registerUnit({
          kind: 'importSpec',
          node: s,
          stmt,
          bindings: new Set([local]),
          refs: new Set(),
        });
      }
    }
  }

  // Pass A (taint): units transitively referenced by the stripped `loader`.
  // Only tainted units are candidates for removal, so untainted top-level code
  // (e.g. side-effectful constants unrelated to `loader`) is never touched.
  const tainted = new Set<PrunableUnit>();
  const taintQueue: string[] = [...loaderSeedRefs];
  while (taintQueue.length) {
    const name = taintQueue.pop()!;
    const defs = bindingToUnits.get(name);
    if (!defs) continue;
    for (const unit of defs) {
      if (tainted.has(unit)) continue;
      tainted.add(unit);
      unit.refs.forEach(r => taintQueue.push(r));
    }
  }

  // Pass B (mark live): BFS from all kept client roots (kept exports, partial
  // exports, non-prunable statements, and untainted top-level units).
  const live = new Set<PrunableUnit>();
  const liveRefQueue: string[] = [];

  for (const stmt of body) {
    if (removedStatements.has(stmt)) continue;
    const partialRefs = keptPartialRefs.get(stmt);
    if (partialRefs) {
      partialRefs.forEach(r => liveRefQueue.push(r));
      continue;
    }
    if (
      stmt.type === 'ImportDeclaration' ||
      stmt.type === 'VariableDeclaration' ||
      ((stmt.type === 'FunctionDeclaration' ||
        stmt.type === 'ClassDeclaration') &&
        isNode(stmt.id))
    ) {
      continue;
    }
    const refs = new Set<string>();
    collectRefs(stmt, refs);
    refs.forEach(r => liveRefQueue.push(r));
  }

  for (const unit of units) {
    if (!tainted.has(unit)) {
      live.add(unit);
      unit.refs.forEach(r => liveRefQueue.push(r));
    }
  }

  while (liveRefQueue.length) {
    const name = liveRefQueue.pop()!;
    const defs = bindingToUnits.get(name);
    if (!defs) continue;
    for (const unit of defs) {
      if (live.has(unit)) continue;
      live.add(unit);
      unit.refs.forEach(r => liveRefQueue.push(r));
    }
  }

  // Pass C (sweep): prune tainted units unreachable from kept client code,
  // including mutually recursive server-only helpers (`a` <-> `b`).
  const removedDeclarators = new Set<AstNode>();
  const removedImportSpecs = new Set<AstNode>();

  for (const unit of units) {
    if (!tainted.has(unit) || live.has(unit)) continue;
    if (unit.kind === 'stmt') {
      removedStatements.add(unit.stmt);
      loaderSlices.push(code.slice(unit.node.start, unit.node.end));
    } else if (unit.kind === 'declarator') {
      removedDeclarators.add(unit.node);
      loaderSlices.push(code.slice(unit.node.start, unit.node.end));
    } else if (unit.kind === 'importSpec') {
      removedImportSpecs.add(unit.node);
      loaderSlices.push(
        `${code.slice(unit.node.start, unit.node.end)}@${code.slice((unit.stmt.source as AstNode).start, (unit.stmt.source as AstNode).end)}`
      );
    }
  }

  // Mark VariableDeclaration / ImportDeclaration statements completely removed when all items are pruned.
  for (const stmt of body) {
    if (removedStatements.has(stmt)) continue;
    if (stmt.type === 'VariableDeclaration') {
      const decls = (stmt.declarations as AstNode[]) || [];
      if (decls.length > 0 && decls.every(d => removedDeclarators.has(d))) {
        removedStatements.add(stmt);
      }
    } else if (stmt.type === 'ImportDeclaration') {
      const specs = (stmt.specifiers as AstNode[]) || [];
      if (specs.length > 0 && specs.every(s => removedImportSpecs.has(s))) {
        removedStatements.add(stmt);
      }
    }
  }

  // Step 3: assemble text edits, preserving newline counts for client line-number alignment.
  const edits: Replacement[] = [];
  for (const stmt of body) {
    if (removedStatements.has(stmt)) {
      edits.push({
        start: stmt.start,
        end: stmt.end,
        text: keepLineCount(code.slice(stmt.start, stmt.end), ''),
      });
      continue;
    }
    const partial = partialReplacements.get(stmt);
    if (partial) {
      for (const p of partial) {
        edits.push({
          start: p.start,
          end: p.end,
          text: keepLineCount(code.slice(p.start, p.end), p.text),
        });
      }
      continue;
    }
    if (stmt.type === 'VariableDeclaration') {
      const declarators = stmt.declarations as AstNode[];
      if (declarators.some(d => removedDeclarators.has(d))) {
        const kept = declarators
          .filter(d => !removedDeclarators.has(d))
          .map(d => code.slice(d.start, d.end))
          .join(', ');
        edits.push({
          start: stmt.start,
          end: stmt.end,
          text: keepLineCount(
            code.slice(stmt.start, stmt.end),
            `${stmt.kind as string} ${kept};`
          ),
        });
      }
    } else if (stmt.type === 'ImportDeclaration') {
      const specifiers = (stmt.specifiers as AstNode[]) || [];
      if (specifiers.some(s => removedImportSpecs.has(s))) {
        const kept = specifiers.filter(s => !removedImportSpecs.has(s));
        const defaultSpec = kept.find(s => s.type === 'ImportDefaultSpecifier');
        const nsSpec = kept.find(s => s.type === 'ImportNamespaceSpecifier');
        const namedSpecs = kept.filter(s => s.type === 'ImportSpecifier');
        const parts: string[] = [];
        if (defaultSpec)
          parts.push(code.slice(defaultSpec.start, defaultSpec.end));
        if (nsSpec) parts.push(code.slice(nsSpec.start, nsSpec.end));
        if (namedSpecs.length) {
          parts.push(
            `{ ${namedSpecs.map(s => code.slice(s.start, s.end)).join(', ')} }`
          );
        }
        const source = code.slice(
          (stmt.source as AstNode).start,
          (stmt.source as AstNode).end
        );
        edits.push({
          start: stmt.start,
          end: stmt.end,
          text: keepLineCount(
            code.slice(stmt.start, stmt.end),
            `import ${parts.join(', ')} from ${source};`
          ),
        });
      }
    }
  }

  edits.sort((a, b) => b.start - a.start);
  let out = code;
  for (const edit of edits) {
    out = out.slice(0, edit.start) + edit.text + out.slice(edit.end);
  }

  const loaderSource = loaderSlices.join('\n');
  const devHash =
    (hasLoader || hasMiddleware || hasHeaders) && options.hash
      ? options.hash(loaderSource)
      : '';
  const trailerLines: string[] = [];
  if (hasLoader) trailerLines.push('export const hasServerLoader = true;');
  if (hasAction) trailerLines.push('export const hasServerAction = true;');
  if (devHash) {
    trailerLines.push(
      `export const __lithentServerLoaderHash = ${JSON.stringify(devHash)};`
    );
  }
  const trailer = trailerLines.length ? `\n${trailerLines.join('\n')}\n` : '';

  return {
    code: out + trailer,
    hasLoader,
    hasAction,
    hasMiddleware,
    hasHeaders,
    loaderSource,
  };
};
