// Finds what a name in the code of an app stands for, without running it
// (docs/ax-dx DC-4): through `const`, functions, imports and `a.b`.

import { childNodes } from './split-route';
import type { AstNode } from './split-route';
import { lineAt } from './source';
import type { Source, SourceFile } from './source';

export type Scope = {
  /** The value of a `const`, the node of a function; nothing for the rest. */
  names: Map<string, AstNode | null>;
  up?: Scope;
};

/** A piece of code, with the names it can see. */
export type Code = { file: SourceFile; node: AstNode; scope: Scope };

export const FUNCTION =
  /^(?:ArrowFunctionExpression|FunctionExpression|FunctionDeclaration)$/;

/** Imports and types, which name things without using them. */
export const NO_CODE = /^(?:ImportDecl|TS(?:Type(?!Assertion)|Interface))/;

/** `as`, `satisfies`, `!` and the like, which give the value they hold. */
export const WRAPPER =
  /^(?:TS(?:As|Satisfies|NonNull|TypeAssertion)\w*|ParenthesizedExpression|ChainExpression)$/;

export const nameOf = (node: AstNode | null | undefined) =>
  node?.type === 'Identifier' ? (node.name as string) : undefined;

/** The scope that has a name, from the inside out. */
export const scopeOf = (name: string, scope: Scope): Scope | undefined =>
  scope.names.has(name) ? scope : scope.up && scopeOf(name, scope.up);

/** The value without `as`, `satisfies` and `!`. */
export const unwrap = (node: AstNode): AstNode =>
  WRAPPER.test(node.type) ? unwrap(node.expression as AstNode) : node;

/** The name of a property; nothing for `...a` and a computed name. */
export const keyOf = (property: AstNode) => {
  if (property.type !== 'Property') return undefined;
  const key = property.key as AstNode;
  return !property.computed && key.type === 'Identifier'
    ? (key.name as string)
    : key.type === 'Literal'
      ? String(key.value)
      : undefined;
};

/**
 * The variable that a node uses, `<Page>` too. Not the `a` of `x.a`,
 * `{ a: 1 }`, `<b a>` and `<a>`, which are only names.
 */
export const usedBy = (node: AstNode, parent: AstNode | undefined) => {
  const { type } = parent || {};
  if (node.type === 'JSXIdentifier') {
    const name = node.name as string;
    return type === 'JSXMemberExpression'
      ? parent!.object === node && name
      : type !== 'JSXAttribute' && /^[^a-z]/.test(name) && name;
  }
  const isLabel =
    !parent?.computed &&
    ((type === 'MemberExpression' && parent!.property === node) ||
      (type === 'Property' && parent!.key === node && !parent!.shorthand));
  return !isLabel && nameOf(node);
};

/** `a.b` or `a['b']`: the name after the dot. */
export const memberOf = (node: AstNode) => {
  if (node.type !== 'MemberExpression') return undefined;
  const property = node.property as AstNode;
  return node.computed
    ? property.type === 'Literal'
      ? String(property.value)
      : undefined
    : (property.name as string | undefined);
};

/** `a` in `a.b[0].c`. */
export const rootOf = (node: AstNode): string | undefined => {
  const value = unwrap(node);
  return value.type === 'MemberExpression'
    ? rootOf(value.object as AstNode)
    : nameOf(value);
};

/** Puts the names that a statement declares into a scope. */
export const bind = (node: AstNode, names: Scope['names']) => {
  const target = node.type.startsWith('Export')
    ? (node.declaration as AstNode | null)
    : node;
  if (target?.type === 'VariableDeclaration') {
    for (const { id, init } of target.declarations as {
      id: AstNode;
      init: AstNode | null;
    }[]) {
      const name = nameOf(id);
      if (name) names.set(name, target.kind === 'const' ? init : null);
      else bindPattern(id, names);
    }
  } else if (target && /^(?:Function|Class)Declaration$/.test(target.type)) {
    const name = nameOf(target.id as AstNode | null);
    if (name) names.set(name, target);
  }
};

/** Every name of a parameter or of `{ a, b }`: its value is not known. */
const bindPattern = (node: AstNode, names: Scope['names']) => {
  const name = nameOf(node);
  if (name) names.set(name, null);
  else if (node.type === 'Property') bindPattern(node.value as AstNode, names);
  else if (node.type === 'AssignmentPattern')
    bindPattern(node.left as AstNode, names);
  else childNodes(node).forEach(child => bindPattern(child, names));
};

/** The names a node adds for what is inside it; nothing when it adds none. */
const namesIn = (node: AstNode): Scope['names'] | undefined => {
  const names: Scope['names'] = new Map();
  const list = (nodes: unknown) => nodes as AstNode[];
  if (FUNCTION.test(node.type)) {
    // The name of `const a = function b() {}` is known only inside it.
    const own =
      node.type === 'FunctionExpression' && nameOf(node.id as AstNode);
    if (own) names.set(own, node);
    for (const param of list(node.params)) bindPattern(param, names);
  } else if (node.type === 'BlockStatement') {
    for (const statement of list(node.body)) bind(statement, names);
  } else if (node.type === 'SwitchStatement') {
    for (const { consequent } of list(node.cases)) {
      for (const statement of list(consequent)) bind(statement, names);
    }
  } else if (/^For(?:In|Of)?Statement$/.test(node.type)) {
    const first = (node.init ?? node.left) as AstNode | null;
    if (first) bind(first, names);
  } else if (node.type === 'CatchClause') {
    if (node.param) bindPattern(node.param as AstNode, names);
  }
  return names.size ? names : undefined;
};

export type Visit = (code: Code, parent?: AstNode) => boolean | void;

/** Whether other code changes an object, so that what is written is not all. */
type IsChanged = (object: Code) => Promise<boolean>;

export type CodeReader = ReturnType<typeof createCodeReader>;

export const createCodeReader = ({ show, declarationOf }: Source) => {
  const tops = new WeakMap<SourceFile, Scope>();
  const topScope = (file: SourceFile) => {
    let scope = tops.get(file);
    if (!scope) {
      scope = { names: new Map() };
      for (const node of file.body()) bind(node, scope.names);
      tops.set(file, scope);
    }
    return scope;
  };

  /** One scope for a node, however often it is walked. */
  const scopes = new WeakMap<AstNode, Scope>();
  const scopeIn = (node: AstNode, up: Scope): Scope => {
    let scope = scopes.get(node);
    if (!scope) {
      const names = namesIn(node);
      scope = names ? { names, up } : up;
      scopes.set(node, scope);
    }
    return scope;
  };

  /** Every node with the names it can see; `visit` may stop the way down. */
  const walk = (
    { file, node, scope }: Code,
    visit: Visit,
    parent?: AstNode
  ) => {
    if (visit({ file, node, scope }, parent) === false) return;
    const inner = scopeIn(node, scope);
    for (const child of childNodes(node)) {
      walk({ file, node: child, scope: inner }, visit, node);
    }
  };
  const walkFile = (file: SourceFile, visit: Visit) =>
    file
      .body()
      .forEach(node => walk({ file, node, scope: topScope(file) }, visit));

  const at = ({ file, node }: Pick<Code, 'file' | 'node'>) =>
    `${show(file.path)}:${lineAt(file.text, node.start)}`;

  const quote = ({ file, node }: Pick<Code, 'file' | 'node'>) => {
    // In one line: the first line of an array may be only its `[`.
    const line = file.text.slice(node.start, node.end).replace(/\s+/g, ' ');
    return `\`${line.length > 60 ? `${line.slice(0, 60)}…` : line}\``;
  };

  /** The code of a name that a file exports itself. */
  const exported = (file: SourceFile, name: string): Code | undefined => {
    const scope = topScope(file);
    for (const node of file.body()) {
      if (node.type === 'ExportDefaultDeclaration' && name === 'default') {
        return { file, node: node.declaration as AstNode, scope };
      }
      if (node.type !== 'ExportNamedDeclaration' || node.source) continue;
      for (const specifier of node.specifiers as AstNode[]) {
        const as = specifier.exported as AstNode;
        if ((as.name ?? as.value) === name) {
          return { file, node: specifier.local as AstNode, scope };
        }
      }
    }
    const node = scope.names.get(name);
    return node ? { file, node, scope } : undefined;
  };

  const importedCode = async (to: string | undefined, name: string) => {
    if (!to) return undefined;
    const declared = await declarationOf(to, name);
    return declared?.name ? exported(declared.file, declared.name) : undefined;
  };

  /**
   * One property of an object; nothing when a `...` after it may have it too,
   * or when other code changes the object.
   */
  const fieldOf = async (
    object: Code,
    name: string,
    isChanged?: IsChanged
  ): Promise<Code | undefined> => {
    for (const node of (object.node.properties as AstNode[]).toReversed()) {
      const key = keyOf(node);
      if (key === undefined) return undefined;
      if (key !== name) continue;
      return (await isChanged?.(object))
        ? undefined
        : { ...object, node: node.value as AstNode };
    }
    return undefined;
  };

  /**
   * Follows names to the code of their value: through `const`, imports and
   * `a.b`. Where that ends, gives the code it could not get past.
   */
  const valueOf = async (
    code: Code,
    isChanged?: IsChanged,
    depth = 0
  ): Promise<Code> => {
    const node = unwrap(code.node);
    const here = { ...code, node };
    if (depth > 50) return here;
    const next = (to: Code) => valueOf(to, isChanged, depth + 1);
    const name = nameOf(node);
    if (name) {
      const scope = scopeOf(name, code.scope);
      if (scope) {
        const value = scope.names.get(name);
        return value ? next({ file: code.file, node: value, scope }) : here;
      }
      const from = code.file.imported.get(name);
      const value = from?.name && (await importedCode(from.to, from.name));
      return value ? next(value) : here;
    }
    if (node.type === 'MemberExpression') {
      const member = memberOf(node);
      if (!member) return here;
      const object = unwrap(node.object as AstNode);
      const from = code.file.imported.get(nameOf(object) || '');
      if (from?.name === null) {
        const value = await importedCode(from.to, member);
        return value ? next(value) : here;
      }
      const value = await next({ ...code, node: object });
      const property =
        value.node.type === 'ObjectExpression' &&
        (await fieldOf(value, member, isChanged));
      return property ? next(property) : here;
    }
    return here;
  };

  return {
    topScope,
    walk,
    walkFile,
    at,
    quote,
    exported,
    fieldOf,
    valueOf,
  };
};
