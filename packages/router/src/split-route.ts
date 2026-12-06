// AST-based route module splitter for `@lithent/router/vite` (DC-31, #151).
// Runs in Vite's `transform` hook (using Rollup/Vite's built-in `this.parse`
// ESTree parser — zero external dependencies) on client route modules when
// `serverLoaders: true`. Strips the `loader` export and any top-level imports
// or declarations referenced exclusively by `loader`, replacing it with
// `export const hasServerLoader = true;`.

type AstNode = {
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

/**
 * Collects identifier names read/referenced inside an AST subtree, skipping
 * non-computed member properties, object literal keys, import/export specifiers,
 * and declaration binding positions.
 */
const collectRefs = (node: AstNode | null | undefined, out: Set<string>) => {
  if (!node) return;
  const visit = (n: AstNode) => {
    switch (n.type) {
      case 'Identifier':
        out.add(n.name as string);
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
        // Default values in destructuring patterns can reference outer identifiers,
        // while binding identifiers themselves do not.
        if (isNode(n.id)) visitPatternDefaults(n.id);
        if (isNode(n.init)) visit(n.init);
        return;
      case 'FunctionDeclaration':
      case 'FunctionExpression':
      case 'ArrowFunctionExpression':
        for (const param of (n.params as AstNode[]) || []) {
          visitPatternDefaults(param);
        }
        if (isNode(n.body)) visit(n.body);
        return;
      case 'ClassDeclaration':
      case 'ClassExpression':
        if (isNode(n.superClass)) visit(n.superClass);
        if (isNode(n.body)) visit(n.body);
        return;
      case 'CatchClause':
        if (isNode(n.param)) visitPatternDefaults(n.param);
        if (isNode(n.body)) visit(n.body);
        return;
      case 'ImportDeclaration':
        return;
      case 'ExportSpecifier':
        if (isNode(n.local)) out.add(n.local.name as string);
        return;
      case 'LabeledStatement':
        if (isNode(n.body)) visit(n.body);
        return;
      case 'BreakStatement':
      case 'ContinueStatement':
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

type Replacement = { start: number; end: number; text: string };

export type SplitRouteResult = {
  code: string;
  hasLoader: boolean;
  /** Raw source slice(s) of the stripped `loader` export, for dev HMR hashing. */
  loaderSource: string;
};

/**
 * Removes the `loader` export and transitively unused top-level declarations
 * and imports that were referenced by `loader`. Returns `hasLoader: false`
 * with the original code untouched when the module does not export `loader`.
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
  const candidateDead = new Set<string>();
  const loaderSlices: string[] = [];
  let hasLoader = false;

  // Step 1: find and remove the `loader` export (variable, function, or specifier).
  for (const stmt of body) {
    if (stmt.type !== 'ExportNamedDeclaration') continue;
    const decl = stmt.declaration as AstNode | null;

    if (decl) {
      if (decl.type === 'FunctionDeclaration') {
        const id = decl.id as AstNode | null;
        if (id && id.name === 'loader') {
          hasLoader = true;
          removedStatements.add(stmt);
          loaderSlices.push(code.slice(stmt.start, stmt.end));
          collectRefs(decl, candidateDead);
        }
      } else if (decl.type === 'VariableDeclaration') {
        const declarators = decl.declarations as AstNode[];
        const loaderDecls = declarators.filter(d => {
          const names = new Set<string>();
          collectPatternBindings(d.id as AstNode, names);
          return names.has('loader');
        });
        if (loaderDecls.length) {
          hasLoader = true;
          for (const d of loaderDecls) {
            loaderSlices.push(code.slice(d.start, d.end));
            collectRefs(d, candidateDead);
          }
          if (loaderDecls.length === declarators.length) {
            removedStatements.add(stmt);
          } else {
            const kept = declarators
              .filter(d => !loaderDecls.includes(d))
              .map(d => code.slice(d.start, d.end))
              .join(', ');
            partialReplacements.set(stmt, [
              {
                start: stmt.start,
                end: stmt.end,
                text: `export ${decl.kind as string} ${kept};`,
              },
            ]);
          }
        }
      }
      continue;
    }

    const specifiers = (stmt.specifiers as AstNode[]) || [];
    const loaderSpecs = specifiers.filter(
      s => isNode(s.exported) && s.exported.name === 'loader'
    );
    if (loaderSpecs.length) {
      hasLoader = true;
      for (const s of loaderSpecs) {
        loaderSlices.push(code.slice(s.start, s.end));
        if (!stmt.source && isNode(s.local)) {
          candidateDead.add(s.local.name as string);
        }
      }
      if (loaderSpecs.length === specifiers.length) {
        removedStatements.add(stmt);
      } else {
        const keptSpecs = specifiers
          .filter(s => !loaderSpecs.includes(s))
          .map(s => code.slice(s.start, s.end))
          .join(', ');
        const fromPart = stmt.source
          ? ` from ${code.slice((stmt.source as AstNode).start, (stmt.source as AstNode).end)}`
          : '';
        partialReplacements.set(stmt, [
          {
            start: stmt.start,
            end: stmt.end,
            text: `export { ${keptSpecs} }${fromPart};`,
          },
        ]);
      }
    }
  }

  if (!hasLoader) {
    return { code, hasLoader: false, loaderSource: '' };
  }

  // Step 2: iteratively prune top-level bindings that were referenced by
  // `loader` (or previously pruned bindings) and have zero remaining uses.
  const removedDeclarators = new Set<AstNode>();
  const removedImportSpecs = new Set<AstNode>();

  const collectActiveRefs = (excludeStmt?: AstNode, excludeDecl?: AstNode) => {
    const refs = new Set<string>();
    for (const stmt of body) {
      if (removedStatements.has(stmt) || stmt === excludeStmt) continue;
      if (stmt.type === 'ImportDeclaration') continue;
      if (stmt.type === 'VariableDeclaration') {
        for (const d of stmt.declarations as AstNode[]) {
          if (removedDeclarators.has(d) || d === excludeDecl) continue;
          collectRefs(d, refs);
        }
        continue;
      }
      if (
        partialReplacements.has(stmt) &&
        stmt.type === 'ExportNamedDeclaration'
      ) {
        const decl = stmt.declaration as AstNode | null;
        if (decl && decl.type === 'VariableDeclaration') {
          for (const d of decl.declarations as AstNode[]) {
            const names = new Set<string>();
            collectPatternBindings(d.id as AstNode, names);
            if (!names.has('loader')) collectRefs(d, refs);
          }
        } else {
          for (const s of (stmt.specifiers as AstNode[]) || []) {
            if (isNode(s.exported) && s.exported.name !== 'loader') {
              collectRefs(s, refs);
            }
          }
        }
        continue;
      }
      collectRefs(stmt, refs);
    }
    return refs;
  };

  let changed = true;
  while (changed) {
    changed = false;
    for (const stmt of body) {
      if (removedStatements.has(stmt)) continue;

      if (
        stmt.type === 'FunctionDeclaration' ||
        stmt.type === 'ClassDeclaration'
      ) {
        const id = stmt.id as AstNode | null;
        if (!id) continue;
        const name = id.name as string;
        if (!candidateDead.has(name)) continue;
        const refs = collectActiveRefs(stmt);
        if (!refs.has(name)) {
          removedStatements.add(stmt);
          collectRefs(stmt, candidateDead);
          changed = true;
        }
        continue;
      }

      if (stmt.type === 'VariableDeclaration') {
        const declarators = stmt.declarations as AstNode[];
        let remaining = 0;
        for (const d of declarators) {
          if (removedDeclarators.has(d)) continue;
          const names = new Set<string>();
          collectPatternBindings(d.id as AstNode, names);
          const allCandidate =
            names.size > 0 && [...names].every(n => candidateDead.has(n));
          if (allCandidate) {
            const refs = collectActiveRefs(undefined, d);
            const anyUsed = [...names].some(n => refs.has(n));
            if (!anyUsed) {
              removedDeclarators.add(d);
              collectRefs(d, candidateDead);
              changed = true;
              continue;
            }
          }
          remaining += 1;
        }
        if (remaining === 0) {
          removedStatements.add(stmt);
          changed = true;
        }
        continue;
      }

      if (stmt.type === 'ImportDeclaration') {
        const specifiers = (stmt.specifiers as AstNode[]) || [];
        // Keep side-effect-only imports (`import './styles.css'`) intact.
        if (specifiers.length === 0) continue;
        const refs = collectActiveRefs(stmt);
        let remaining = 0;
        for (const s of specifiers) {
          if (removedImportSpecs.has(s)) continue;
          const local = (s.local as AstNode).name as string;
          if (candidateDead.has(local) && !refs.has(local)) {
            removedImportSpecs.add(s);
            changed = true;
            continue;
          }
          remaining += 1;
        }
        if (remaining === 0) {
          removedStatements.add(stmt);
          changed = true;
        }
      }
    }
  }

  // Step 3: assemble text edits.
  const edits: Replacement[] = [];
  for (const stmt of body) {
    if (removedStatements.has(stmt)) {
      edits.push({ start: stmt.start, end: stmt.end, text: '' });
      continue;
    }
    const partial = partialReplacements.get(stmt);
    if (partial) {
      edits.push(...partial);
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
          text: `${stmt.kind as string} ${kept};`,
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
          text: `import ${parts.join(', ')} from ${source};`,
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
  const devHash = options.hash ? options.hash(loaderSource) : '';
  const trailer = devHash
    ? `\nexport const hasServerLoader = true;\nexport const __lithentServerLoaderHash = ${JSON.stringify(devHash)};\n`
    : `\nexport const hasServerLoader = true;\n`;

  return {
    code: out + trailer,
    hasLoader: true,
    loaderSource,
  };
};
