// Finds what an app does with an array or object that is written in its code
// (docs/ax-dx DC-4): whether it changes it, or gives it to code that may.
// Every use is followed: names, imports, parameters, loops and callbacks. A use
// that is not known to only read counts as one that may change it.

import {
  FUNCTION,
  NO_CODE,
  WRAPPER,
  keyOf,
  memberOf,
  nameOf,
  rootOf,
  scopeOf,
  unwrap,
  usedBy,
} from './code';
import type { Code, CodeReader, Scope } from './code';
import type { AstNode } from './split-route';
import type { Source, SourceFile } from './source';

type Place = { file: SourceFile; node: AstNode };

export type Uses = {
  /** Where the app changes it, the first place. */
  changed?: Place;
  /** Where it goes to code that may change it. */
  given: Place[];
};

/**
 * Where the value is inside an expression: the names that lead to it from the
 * outside in. Nothing when it is the value, or a part of it. In `{ a: [value] }`
 * it is `['a', '0']`.
 */
type Held = readonly string[];
/** Any name leads to it: `x[i]`. */
const ANY = '*';
/** A new object with the parts of the value: `[...value]`, `{ ...value }`. */
const COPY = '...';
const VALUE: Held = [];
/** Deeper than this is no code of a person: a loop puts it into itself. */
const DEEPEST = 6;

/** One item, when all of them are taken in turn. */
const itemOf = (held: Held): Held => held.slice(1);
/** A new list or object of the same items. */
const copyOf = (held: Held): Held => (held.length ? held : [COPY]);
/** A new list, where an item may have another place. */
const listOf = (held: Held): Held =>
  held.length && held[0] !== COPY ? [ANY, ...held.slice(1)] : [COPY];
/** The pairs of `Object.entries()`. */
const pairsOf = (held: Held): Held => [ANY, '1', ...itemOf(held)];

/** Methods that change the array they are called on. */
const MUTATE =
  /^(?:push|unshift|splice|pop|shift|reverse|sort|fill|copyWithin)$/;
/** Methods that call a function with each item. */
const EACH =
  /^(?:forEach|map|filter|find|findLast|some|every|flatMap|findIndex|findLastIndex|reduce|reduceRight|toSorted)$/;
/** Methods, and functions of JavaScript, by where the value is in their result. */
const RESULTS: [RegExp, (held: Held) => Held][] = [
  [/^(?:find|findLast|at|get)$/, itemOf],
  [
    /^(?:filter|slice|concat|toSorted|toReversed|toSpliced|with|values|Object\.values|Array\.from|Set|WeakSet)$/,
    listOf,
  ],
  [/^(?:flat)$/, held => (held.length > 1 ? listOf(itemOf(held)) : [COPY])],
  [/^(?:entries|Object\.entries)$/, pairsOf],
  [
    /^(?:Object\.fromEntries|Map|WeakMap)$/,
    held => [ANY, ...itemOf(itemOf(held))],
  ],
  [/^Array\.of$/, held => [ANY, ...held]],
  [
    /^(?:Object\.(?:freeze|seal|preventExtensions)|Promise\.(?:resolve|all))$/,
    held => held,
  ],
];
const resultOf = (name: string, held: Held) =>
  RESULTS.find(([names]) => names.test(name))?.[1](held);
/** Methods that put a value into the object they are called on. */
const STORE = /^(?:push|unshift|splice|fill|add|set)$/;

/** Uses that read a value and keep nothing of it. */
const READ =
  /^(?:Expression|If|While|DoWhile|For|ForIn|Switch)Statement$|^SwitchCase$|^(?:Binary|Unary)Expression$|^TemplateLiteral$|^JSX/;
/** Expressions that give one of the values in them. */
const PASS = /^(?:Await|Conditional|Logical|Sequence)Expression$/;

/** Functions of JavaScript that only read what they are given. */
const READERS =
  /^(?:console\.\w+|JSON\.stringify|Array\.isArray|Object\.(?:keys|is|hasOwn|isFrozen|getOwnPropertyNames)|String|Boolean|Number|structuredClone)$/;

/** Packages of Lithent: none of them changes the routes it is given. */
const OURS = /^(?:lithent|@lithent\/[^/]+)(?:\/|$)/;

export const createChanges = (
  { load, declarationOf }: Source,
  { topScope, walkFile, exported, valueOf }: CodeReader,
  /** Every script of the app. */
  scripts: string[]
) => {
  // --- where names are used ----------------------------------------------------

  type Index = {
    parents: Map<AstNode, AstNode | undefined>;
    scopes: Map<AstNode, Scope>;
    /** By the scope that declares the name, or the file for an import. */
    names: Map<Scope | SourceFile, Map<string, AstNode[]>>;
  };
  const indexes = new Map<SourceFile, Index>();
  const indexOf = (file: SourceFile) => {
    let index = indexes.get(file);
    if (!index) {
      const { parents, scopes, names } = (index = {
        parents: new Map(),
        scopes: new Map(),
        names: new Map(),
      } as Index);
      indexes.set(file, index);
      walkFile(file, ({ node, scope }, parent) => {
        if (NO_CODE.test(node.type)) return false;
        parents.set(node, parent);
        scopes.set(node, scope);
        const name = usedBy(node, parent);
        const owner = name && (scopeOf(name, scope) || file);
        if (!owner) return undefined;
        const ofOwner = names.get(owner) || new Map<string, AstNode[]>();
        names.set(owner, ofOwner);
        const uses = ofOwner.get(name);
        if (uses) uses.push(node);
        else ofOwner.set(name, [node]);
        return undefined;
      });
    }
    return index;
  };

  type Import = { file: SourceFile; name: string };
  let imports:
    | Promise<{
        /** Who imports a name, by the name and the file that declares it. */
        named: Map<string, Import[]>;
        /** `import * as a`, with the file it names. */
        whole: (Import & { to: string })[];
      }>
    | undefined;
  const findImports = async () => {
    const named = new Map<string, Import[]>();
    const whole: (Import & { to: string })[] = [];
    for (const path of scripts) {
      const file = await load(path);
      for (const [name, from] of file.imported) {
        if (!from.to) continue;
        if (from.name === null) {
          whole.push({ file, name, to: from.to });
          continue;
        }
        const declared = await declarationOf(from.to, from.name);
        if (!declared) continue;
        const key = `${declared.name}\0${declared.file.path}`;
        const known = named.get(key);
        if (known) known.push({ file, name });
        else named.set(key, [{ file, name }]);
      }
    }
    return { named, whole };
  };

  /** Every use of a name that a file exports, in the files that import it. */
  const usesOfExport = async (file: SourceFile, name: string) => {
    const { named, whole } = await (imports ||= findImports());
    const uses: Place[] = [];
    const nodesOf = (importer: Import) =>
      indexOf(importer.file).names.get(importer.file)?.get(importer.name) || [];
    for (const importer of named.get(`${name}\0${file.path}`) || []) {
      for (const node of nodesOf(importer)) {
        uses.push({ file: importer.file, node });
      }
    }
    for (const importer of whole) {
      for (const node of nodesOf(importer)) {
        const parent = indexOf(importer.file).parents.get(node);
        const member = parent && memberOf(parent);
        const declared = member && (await declarationOf(importer.to, member));
        if (declared && declared.file === file && declared.name === name) {
          uses.push({ file: importer.file, node: parent });
        }
      }
    }
    return uses;
  };

  /** Every use of a name of a scope, in other files too. */
  const usesOfName = async (file: SourceFile, name: string, scope: Scope) => {
    const uses: Place[] = (indexOf(file).names.get(scope)?.get(name) || []).map(
      node => ({ file, node })
    );
    if (scope !== topScope(file)) return uses;
    for (const as of file.exports) {
      const { node } = exported(file, as) || {};
      // `export { a as b }`, `export default a`, `export default function a`.
      const local = node?.type.endsWith('Declaration')
        ? nameOf(node.id as AstNode | null)
        : nameOf(node);
      if ((local || as) === name) uses.push(...(await usesOfExport(file, as)));
    }
    return uses;
  };

  // --- where a value goes ------------------------------------------------------

  /**
   * Follows a literal to every use. `mine` tells the literals that are looked
   * at themselves, `matters` the properties that count when they change.
   */
  const usesOf = async (
    { file, node }: Place,
    {
      mine = () => false,
      matters = () => true,
      leadsOn = () => true,
      isSafe = () => false,
    }: {
      mine?: (node: AstNode) => boolean;
      /** Whether a change of this property counts. Without a name: any. */
      matters?: (name: string | undefined) => boolean;
      /** Whether more of the value is behind this property. */
      leadsOn?: (name: string | undefined) => boolean;
      /** Calls that only read. */
      isSafe?: (code: Code) => boolean;
    } = {}
  ): Promise<Uses> => {
    const changed: Place[] = [];
    const given = new Map<AstNode, Place>();
    /** What was followed, with where the value was. */
    const done = new Map<AstNode, Set<string>>();
    const isNew = (key: AstNode, held: Held) => {
      const seen = done.get(key) || new Set();
      done.set(key, seen);
      return seen.size < seen.add(held.join('\0')).size;
    };

    const parentOf = (file: SourceFile, node: AstNode) =>
      indexOf(file).parents.get(node);
    /** The expression around a node that has its value: `(a as B)!`. */
    const outer = (file: SourceFile, node: AstNode): AstNode => {
      const parent = parentOf(file, node);
      return parent && WRAPPER.test(parent.type) ? outer(file, parent) : node;
    };
    const codeOf = (file: SourceFile, node: AstNode): Code => ({
      file,
      node,
      scope: indexOf(file).scopes.get(node)!,
    });
    const give = (file: SourceFile, node: AstNode) => {
      given.set(node, { file, node });
    };

    /** Follows an expression to what is done with it. */
    const follow = async (
      file: SourceFile,
      start: AstNode,
      held: Held
    ): Promise<void> => {
      const node = outer(file, start);
      if (!isNew(node, held)) return undefined;
      const parent = parentOf(file, node);
      if (!parent) return undefined;
      if (held.length > DEEPEST) return give(file, parent);
      const { type } = parent;
      const around = () => parentOf(file, parent)!;

      if (type === 'MemberExpression') {
        return parent.object === node ? member(file, parent, held) : undefined;
      }
      if (PASS.test(type)) {
        return parent.test === node ? undefined : follow(file, parent, held);
      }
      if (type === 'VariableDeclarator') {
        return parent.init === node
          ? hold(file, parent.id as AstNode, held)
          : undefined;
      }
      if (type === 'AssignmentPattern') {
        return parent.right === node
          ? hold(file, parent.left as AstNode, held)
          : undefined;
      }
      if (type === 'AssignmentExpression') {
        if (parent.right !== node) return undefined;
        await store(file, parent.left as AstNode, held, parent);
        return follow(file, parent, held);
      }
      if (type === 'ForOfStatement') {
        if (parent.right !== node) return undefined;
        const left = parent.left as AstNode;
        const [declared] = (left.declarations as AstNode[]) || [];
        const item = declared ? (declared.id as AstNode) : left;
        return hold(file, item, itemOf(held));
      }
      if (type === 'CallExpression' || type === 'NewExpression') {
        return parent.callee === node
          ? undefined
          : argument(file, parent, node, held);
      }
      if (type === 'ArrayExpression') {
        const items = parent.elements as (AstNode | null)[];
        const i = items.indexOf(node);
        const isMoved = items
          .slice(0, i)
          .some(item => item?.type === 'SpreadElement');
        return within(file, parent, [isMoved ? ANY : String(i), ...held]);
      }
      if (type === 'SpreadElement') {
        const { type } = around();
        if (type === 'ArrayExpression') {
          return within(file, around(), listOf(held));
        }
        return type === 'ObjectExpression'
          ? within(file, around(), copyOf(held))
          : argument(file, around(), parent, itemOf(held));
      }
      if (type === 'Property') {
        return around().type === 'ObjectExpression' && parent.value === node
          ? within(file, around(), [keyOf(parent) ?? ANY, ...held])
          : undefined;
      }
      if (type === 'ReturnStatement') {
        let fn: AstNode | undefined = parent;
        while (fn && !FUNCTION.test(fn.type)) fn = parentOf(file, fn);
        return fn && result(file, fn, held);
      }
      if (FUNCTION.test(type)) {
        return parent.body === node ? result(file, parent, held) : undefined;
      }
      if (type === 'ExportDefaultDeclaration') {
        for (const use of await usesOfExport(file, 'default')) {
          await follow(use.file, use.node, held);
        }
        return undefined;
      }
      if (
        type === 'TemplateLiteral' &&
        around().type === 'TaggedTemplateExpression'
      ) {
        return give(file, around());
      }
      return READ.test(type) ||
        // A name that is declared here, or exported: see `usesOfName`.
        /^(?:Export|Import)\w*Specifier$|Pattern$|^RestElement$|^CatchClause$/.test(
          type
        )
        ? undefined
        : give(file, parent);
    };

    /** A new array or object that holds the value, unless it is one of `mine`. */
    const within = async (file: SourceFile, node: AstNode, held: Held) =>
      mine(node) ? undefined : follow(file, node, held);

    /** Where the value is in `x.name`; nothing when it is not there. */
    const inMember = (held: Held, name: string | undefined) => {
      const [first, ...rest] = held;
      if (name === 'length') return undefined;
      if (!first || first === COPY) return leadsOn(name) ? VALUE : undefined;
      return first === ANY || !name || name === ANY || name === first
        ? rest
        : undefined;
    };

    /** `x.name`, and what is done with it. */
    const member = async (
      file: SourceFile,
      node: AstNode,
      held: Held
    ): Promise<void> => {
      const name = memberOf(node);
      const whole = outer(file, node);
      const parent = parentOf(file, whole);
      if (parent?.type === 'CallExpression' && parent.callee === whole) {
        return method(file, parent, name, held);
      }
      const isTarget =
        (parent?.type === 'AssignmentExpression' && parent.left === whole) ||
        parent?.type === 'UpdateExpression' ||
        (parent?.type === 'UnaryExpression' && parent.operator === 'delete') ||
        (/^For(?:In|Of)Statement$/.test(parent?.type || '') &&
          parent!.left === whole) ||
        /^(?:ArrayPattern|RestElement)$/.test(parent?.type || '') ||
        (parent?.type === 'AssignmentPattern' && parent.left === whole) ||
        (parent?.type === 'Property' &&
          parent.value === whole &&
          parentOf(file, parent)?.type === 'ObjectPattern');
      if (isTarget) {
        if (!held.length && matters(name)) changed.push({ file, node: whole });
        return undefined;
      }
      const inner = inMember(held, name);
      return inner && follow(file, whole, inner);
    };

    /** `x.name()`. */
    const method = async (
      file: SourceFile,
      call: AstNode,
      name: string | undefined,
      held: Held
    ): Promise<void> => {
      if (!name) return give(file, call);
      const [first, second] = call.arguments as AstNode[];
      if (MUTATE.test(name) && !held.length) {
        changed.push({ file, node: call });
        return undefined;
      }
      if (EACH.test(name) && first) {
        const item = itemOf(held);
        // `reduce(fn, [])` gives the item second; without `[]` also first.
        await callback(
          file,
          first,
          call,
          !name.startsWith('reduce')
            ? [item, undefined, held]
            : [second ? undefined : item, item, undefined, held]
        );
      }
      if (name === 'then' && first) await callback(file, first, call, [held]);
      const inside = resultOf(name, held);
      return inside && follow(file, call, inside);
    };

    /** A function that is called with the value in some of its parameters. */
    const callback = async (
      file: SourceFile,
      node: AstNode,
      call: AstNode,
      values: (Held | undefined)[]
    ) => {
      if (nameOf(node) === 'Boolean') return;
      const fn = await valueOf(codeOf(file, node));
      if (!FUNCTION.test(fn.node.type)) return give(file, call);
      for (const [i, held] of values.entries()) {
        if (held) await parameter(fn, i, held);
      }
    };

    const parameter = async (fn: Code, i: number, held: Held) => {
      const params = fn.node.params as AstNode[];
      const last = params.at(-1);
      if (last?.type === 'RestElement' && i >= params.length - 1) {
        const place = String(i - params.length + 1);
        await hold(fn.file, last.argument as AstNode, [place, ...held]);
      } else if (params[i]) await hold(fn.file, params[i], held);
    };

    /** The names of a declaration, a parameter or `{ a, b }` have the value. */
    const hold = async (
      file: SourceFile,
      target: AstNode,
      held: Held
    ): Promise<void> => {
      const name = nameOf(target);
      if (name) {
        const scope = scopeOf(name, codeOf(file, target).scope);
        if (!scope) return give(file, target);
        if (!isNew(target, held)) return undefined;
        for (const use of await usesOfName(file, name, scope)) {
          if (use.node !== target) await follow(use.file, use.node, held);
        }
        return undefined;
      }
      if (target.type === 'AssignmentPattern') {
        return hold(file, target.left as AstNode, held);
      }
      const inside = async (item: AstNode, key: string | undefined) => {
        const inner =
          item.type === 'RestElement' ? copyOf(held) : inMember(held, key);
        const to = (
          item.type === 'RestElement'
            ? item.argument
            : item.type === 'Property'
              ? item.value
              : item
        ) as AstNode;
        if (inner) await hold(file, to, inner);
      };
      if (target.type === 'ArrayPattern') {
        const items = target.elements as (AstNode | null)[];
        for (const [i, item] of items.entries()) {
          if (item) await inside(item, String(i));
        }
        return undefined;
      }
      if (target.type === 'ObjectPattern') {
        for (const item of target.properties as AstNode[]) {
          await inside(item, keyOf(item));
        }
        return undefined;
      }
      return give(file, target);
    };

    /** `target = x`: the object around the target has it from now on. */
    const store = async (
      file: SourceFile,
      target: AstNode,
      held: Held,
      use: AstNode
    ): Promise<void> => {
      const left = unwrap(target);
      if (left.type === 'MemberExpression') {
        const inside = [memberOf(left) ?? ANY, ...held];
        return store(file, left.object as AstNode, inside, use);
      }
      const name = nameOf(left);
      return /Pattern$/.test(left.type) ||
        (name && scopeOf(name, codeOf(file, left).scope))
        ? hold(file, left, held)
        : give(file, use);
    };

    /** `fn(x)` and `new Fn(x)`. */
    const argument = async (
      file: SourceFile,
      call: AstNode,
      node: AstNode,
      held: Held
    ): Promise<void> => {
      const callee = unwrap(call.callee as AstNode);
      const given = call.arguments as AstNode[];
      const i = given.indexOf(node);
      const code = codeOf(file, callee);
      if (isSafe({ ...code, node: call })) return undefined;

      const root = rootOf(callee);
      const from = file.imported.get(root || '');
      const isLocal = !!root && !!scopeOf(root, code.scope);
      const method = memberOf(callee);
      if (from && !isLocal && OURS.test(from.specifier)) {
        // `matchRoutes(routes, '/a')` gives `[{ route }]`.
        const isMatch = (method || from.name) === 'matchRoutes';
        return follow(file, call, isMatch ? [ANY, 'route'] : [ANY, ...held]);
      }
      if (root && !from && !isLocal) {
        const name = method ? `${root}.${method}` : root;
        if (READERS.test(name)) return undefined;
        if (/^Object\.(?:assign|definePropert\w+)$/.test(name)) {
          if (i) return store(file, given[0], copyOf(held), call);
          if (!held.length) changed.push({ file, node: call });
          return undefined;
        }
        const inside = resultOf(name, held);
        if (inside) {
          if (name === 'Array.from' && given[1]) {
            await callback(file, given[1], call, [itemOf(held)]);
          }
          return follow(file, call, inside);
        }
      }

      const fn = await valueOf(code);
      if (FUNCTION.test(fn.node.type)) {
        const { length } = fn.node.params as AstNode[];
        const last = node.type === 'SpreadElement' ? length : i + 1;
        for (let at = i; at < last; at++) await parameter(fn, at, held);
        return undefined;
      }
      if (method === 'concat') return follow(file, call, listOf(held));
      return method && STORE.test(method)
        ? store(file, callee.object as AstNode, [ANY, ...held], call)
        : give(file, call);
    };

    /** What a function returns, where the function is called. */
    const result = async (
      file: SourceFile,
      start: AstNode,
      held: Held
    ): Promise<void> => {
      const fn = outer(file, start);
      const parent = parentOf(file, fn);
      if (parent?.type === 'CallExpression') {
        const name = memberOf(unwrap(parent.callee as AstNode)) || '';
        if (parent.callee === fn || name === 'then') {
          return follow(file, parent, held);
        }
        if (name === 'map') return follow(file, parent, [ANY, ...held]);
        if (name === 'flatMap') return follow(file, parent, listOf(held));
        if (name.startsWith('reduce')) {
          await parameter({ ...codeOf(file, start) }, 0, held);
          return follow(file, parent, held);
        }
        if (EACH.test(name)) return undefined;
      }

      const isDefault = parent?.type === 'ExportDefaultDeclaration';
      const name =
        nameOf(start.id as AstNode | null) ||
        (parent?.type === 'VariableDeclarator' &&
          nameOf(parent.id as AstNode)) ||
        '';
      const scope = scopeOf(name, codeOf(file, parent || fn).scope);
      if (!scope && !isDefault) return give(file, parent || fn);
      for (const use of [
        ...(scope ? await usesOfName(file, name, scope) : []),
        ...(isDefault ? await usesOfExport(file, 'default') : []),
      ]) {
        const at = outer(use.file, use.node);
        const around = parentOf(use.file, at);
        if (around?.type === 'CallExpression' && around.callee === at) {
          await follow(use.file, around, held);
        } else if (
          around &&
          around.id !== at &&
          !/^Export/.test(around.type) &&
          !READ.test(around.type)
        ) {
          // The function goes somewhere: who calls it is not known.
          give(use.file, around);
        }
      }
      return undefined;
    };

    await follow(file, node, VALUE);
    const inOrder = (a: Place, b: Place) =>
      a.file.path.localeCompare(b.file.path, 'en') ||
      a.node.start - b.node.start;
    return {
      changed: changed.sort(inOrder)[0],
      given: [...given.values()].sort(inOrder),
    };
  };

  return { usesOf };
};
