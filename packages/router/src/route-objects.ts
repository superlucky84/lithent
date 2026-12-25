// Reads route objects from the code of an app that gives them to a router
// itself (docs/ax-dx DC-4): the array of createBrowserRouter() and the like,
// and arrays of type `RouteObject[]`. Nothing of the app runs. What cannot be
// read for certain is an error with its place, not a part of the routes.

import type { ResolvedConfig } from 'vite';
import { childNodes } from './split-route';
import type { AstNode } from './split-route';
import { ROUTES_MODULE, lineAt } from './source';
import type { Link, Source, SourceFile } from './source';

type Scope = {
  /** The value of a `const`, the node of a function; nothing for the rest. */
  names: Map<string, AstNode | null>;
  up?: Scope;
};

/** A piece of code, with the names it can see. */
export type Code = { file: SourceFile; node: AstNode; scope: Scope };

/** What a route has, by the names of a route object. */
export const ROUTE_PARTS = [
  'Component',
  'Layout',
  'ErrorBoundary',
  'HydrateFallback',
  'loader',
  'clientLoader',
  'action',
  'clientAction',
  'middleware',
  'clientMiddleware',
  'headers',
  'validateSearch',
  'shouldRevalidate',
  'staleTime',
  'handle',
  'meta',
  'links',
];

export const sortParts = (names: Iterable<string>) => {
  const given = new Set(names);
  return ROUTE_PARTS.filter(name => given.has(name));
};

/** A file that gives a route something. */
export type RoutePart = {
  file: string;
  /** Unknown for a file that is not JavaScript. */
  provides?: string[];
  /** Written in the route object itself: only this code, not its whole file. */
  code?: Code[];
};

export type RouteCode = {
  path?: string;
  index?: boolean;
  caseSensitive?: boolean;
  /** Where the route object is. */
  place?: { file: string; line: number; node: AstNode };
  parts: RoutePart[];
  children?: RouteCode[];
};

export type RouterCode = {
  /** The file of the routes, with the line in an app of route objects. */
  source: string;
  routes: RouteCode[];
  basename: string;
  /** `createHashRouter()`: the address is behind the `#`. */
  hash: boolean;
};

const PACKAGES = ['@lithent/router', '@lithent/router/server'];
const CREATE =
  /^create(?:Router|BrowserRouter|HashRouter|MemoryRouter|StaticHandler)$/;
/** A file without one of these has no routes to read. */
const MENTIONS =
  /\bcreate(?:Browser|Hash|Memory)?Router\b|\bcreateStaticHandler\b|\bRouteObject\b/;
const MUTATE =
  /^(?:push|unshift|splice|pop|shift|reverse|sort|fill|copyWithin)$/;
const FUNCTION =
  /^(?:ArrowFunctionExpression|FunctionExpression|FunctionDeclaration)$/;

/** The functions that register AI tools, and which argument describes them. */
const TOOLS: Record<string, number> = {
  'lithent/agent agentAction': 0,
  'lithent/agent registerAgentTool': 1,
  '@lithent/router/agent defineRouteAgent': 0,
};

const nameOf = (node: AstNode | null | undefined) =>
  node?.type === 'Identifier' ? (node.name as string) : undefined;

/** The scope that has a name, from the inside out. */
const scopeOf = (name: string, scope: Scope): Scope | undefined =>
  scope.names.has(name) ? scope : scope.up && scopeOf(name, scope.up);

/** The value without `as`, `satisfies` and `!`. */
const unwrap = (node: AstNode): AstNode =>
  /^(?:TS(?:As|Satisfies|NonNull|TypeAssertion)\w*|ParenthesizedExpression|ChainExpression)$/.test(
    node.type
  )
    ? unwrap(node.expression as AstNode)
    : node;

const keyOf = (property: AstNode) => {
  const key = property.key as AstNode;
  return !property.computed && key.type === 'Identifier'
    ? (key.name as string)
    : key.type === 'Literal'
      ? String(key.value)
      : undefined;
};

/** `a.b` or `a['b']`: the name after the dot. */
const memberOf = (node: AstNode) => {
  const property = node.property as AstNode;
  return node.computed
    ? property.type === 'Literal'
      ? String(property.value)
      : undefined
    : (property.name as string | undefined);
};

/** `a` in `a.b[0].c`. */
const rootOf = (node: AstNode): string | undefined => {
  const value = unwrap(node);
  return value.type === 'MemberExpression'
    ? rootOf(value.object as AstNode)
    : nameOf(value);
};

const bind = (node: AstNode, names: Scope['names']) => {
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

export type RouteObjects = ReturnType<typeof routeObjects>;

export const routeObjects = (source: Source, config: ResolvedConfig) => {
  const { show, load, resolve, declarationOf, gaps } = source;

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

  /** Every node with the names it can see; `visit` may stop the way down. */
  const walk = (
    { file, node, scope }: Code,
    visit: (code: Code) => boolean | void
  ) => {
    if (visit({ file, node, scope }) === false) return;
    let inner = scope;
    if (FUNCTION.test(node.type)) {
      inner = { names: new Map(), up: scope };
      for (const param of node.params as AstNode[]) {
        bindPattern(param, inner.names);
      }
    } else if (node.type === 'BlockStatement') {
      inner = { names: new Map(), up: scope };
      for (const statement of node.body as AstNode[]) {
        bind(statement, inner.names);
      }
    }
    for (const child of childNodes(node)) {
      walk({ file, node: child, scope: inner }, visit);
    }
  };
  const walkFile = (file: SourceFile, visit: (code: Code) => boolean | void) =>
    file
      .body()
      .forEach(node => walk({ file, node, scope: topScope(file) }, visit));

  const changes = new WeakMap<SourceFile, Set<string>>();
  /** The names whose value the file changes: `routes.push()`, `routes[0] = …`. */
  const changed = (file: SourceFile) => {
    let names = changes.get(file);
    if (!names) {
      names = new Set();
      const add = (node: AstNode) => {
        const target = unwrap(node);
        const name = target.type === 'MemberExpression' && rootOf(target);
        if (name) names!.add(name);
      };
      walkFile(file, ({ node }) => {
        if (node.type === 'AssignmentExpression') add(node.left as AstNode);
        if (node.type === 'CallExpression') {
          const callee = unwrap(node.callee as AstNode);
          if (
            callee.type === 'MemberExpression' &&
            MUTATE.test(memberOf(callee) || '')
          ) {
            add(callee);
          }
        }
      });
      changes.set(file, names);
    }
    return names;
  };

  const at = ({ file, node }: Code) =>
    `${show(file.path)}:${lineAt(file.text, node.start)}`;

  const fail = (code: Code, why = 'is not written out in the code'): never => {
    const { text } = code.file;
    const line = text.slice(code.node.start, code.node.end).split('\n')[0];
    throw new Error(
      `Cannot read the routes at ${at(code)}: \`${line.length > 60 ? `${line.slice(0, 60)}…` : line}\` ${why}.\n` +
        'The routes are read from the code without running the app, so that the answer is never a part of them. ' +
        'Write them as an array of objects, or list them in routes.ts with lithentRouter() from @lithent/router/vite.'
    );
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
    if (!to || to === ROUTES_MODULE) return undefined;
    const declared = await declarationOf(to, name);
    return declared?.name ? exported(declared.file, declared.name) : undefined;
  };

  /**
   * Follows names to the code of their value: through `const`, imports and
   * `a.b`. Where that ends, gives the code it could not get past.
   */
  const valueOf = async (code: Code, depth = 0): Promise<Code> => {
    const node = unwrap(code.node);
    const here = { ...code, node };
    if (depth > 50) return here;
    const name = nameOf(node);
    if (name) {
      if (changed(code.file).has(name)) return here;
      const scope = scopeOf(name, code.scope);
      if (scope) {
        const value = scope.names.get(name);
        return value
          ? valueOf({ file: code.file, node: value, scope }, depth + 1)
          : here;
      }
      const from = code.file.imported.get(name);
      const next = from?.name && (await importedCode(from.to, from.name));
      return next ? valueOf(next, depth + 1) : here;
    }
    if (node.type === 'MemberExpression') {
      const member = memberOf(node);
      if (!member) return here;
      const object = unwrap(node.object as AstNode);
      const from = code.file.imported.get(nameOf(object) || '');
      if (from?.name === null) {
        const next = await importedCode(from.to, member);
        return next ? valueOf(next, depth + 1) : here;
      }
      const value = await valueOf({ ...code, node: object }, depth + 1);
      const property =
        value.node.type === 'ObjectExpression' && fieldOf(value, member);
      return property ? valueOf(property, depth + 1) : here;
    }
    return here;
  };

  /** One property of an object; nothing when a `...` may have it too. */
  const fieldOf = (object: Code, name: string): Code | undefined => {
    const properties = object.node.properties as AstNode[];
    if (
      properties.some(({ type, computed }) => type !== 'Property' || computed)
    )
      return undefined;
    const property = properties.filter(node => keyOf(node) === name).pop();
    return property && { ...object, node: property.value as AstNode };
  };

  /** A string the code spells out, also in parts: `${base}/new`. */
  const stringOf = async (code: Code): Promise<string | undefined> => {
    const value = await valueOf(code);
    const { node } = value;
    const join = async (nodes: AstNode[]) => {
      const parts = await Promise.all(
        nodes.map(part => stringOf({ ...value, node: part }))
      );
      return parts.includes(undefined) ? undefined : (parts as string[]);
    };
    if (node.type === 'Literal') {
      return typeof node.value === 'string' ? node.value : undefined;
    }
    if (node.type === 'TemplateLiteral') {
      const parts = await join(node.expressions as AstNode[]);
      return (
        parts &&
        (node.quasis as { value: { cooked: string } }[])
          .map(({ value: { cooked } }, i) => cooked + (parts[i] ?? ''))
          .join('')
      );
    }
    if (node.type === 'BinaryExpression' && node.operator === '+') {
      const parts = await join([node.left as AstNode, node.right as AstNode]);
      return parts?.join('');
    }
    return undefined;
  };

  const isUndefined = (code: Code) =>
    nameOf(code.node) === 'undefined' ||
    (code.node.type === 'Literal' && code.node.value === null);

  /** The names of a route object that a file exports. */
  const partsOf = async (path: string): Promise<string[] | undefined> => {
    const names = new Set<string>();
    const seen = new Set<string>();
    const add = async (from: string) => {
      if (seen.has(from) || from === ROUTES_MODULE) return;
      seen.add(from);
      const file = await load(from);
      for (const name of [...file.exports, ...file.reexports.keys()]) {
        if (name !== 'default') names.add(name);
        else if (from === path) names.add('Component');
      }
      for (const star of file.stars) if (star) await add(star);
    };
    if (!/\.[cm]?[jt]sx?$/.test(path) || (await load(path)).error) {
      return undefined;
    }
    await add(path);
    return sortParts(names);
  };

  /** What a function gives back, when it has one way out. */
  const returned = (fn: AstNode): AstNode | undefined => {
    const body = fn.body as AstNode;
    if (body.type !== 'BlockStatement') return unwrap(body);
    const last = (body.body as AstNode[]).at(-1);
    return last?.type === 'ReturnStatement' && last.argument
      ? unwrap(last.argument as AstNode)
      : undefined;
  };

  /** `lazy: () => import('./page')`: the file, and what the route takes from it. */
  const lazyPart = async (code: Code): Promise<RoutePart | undefined> => {
    const fn = await valueOf(code);
    if (!FUNCTION.test(fn.node.type)) return fail(code);
    const imports: Code[] = [];
    walk(fn, inner => {
      if (inner.node.type === 'ImportExpression') imports.push(inner);
    });
    const [only] = imports;
    if (imports.length !== 1) return fail(code, 'does not import one file');
    const specifier = await stringOf({
      ...only,
      node: only.node.source as AstNode,
    });
    if (specifier === undefined) return fail(only);
    const file = await resolve(specifier, fn.file.path, () =>
      fail(only, 'names a file that was not found')
    );
    if (!file) return undefined;

    let result = returned(fn.node);
    if (result?.type === 'AwaitExpression') {
      result = unwrap(result.argument as AstNode);
    }
    if (result === only.node) return { file, provides: await partsOf(file) };
    // `.then(module => ({ default: module.Page }))`
    const then =
      result?.type === 'CallExpression' &&
      memberOf(unwrap(result.callee as AstNode)) === 'then' &&
      (result.arguments as AstNode[])[0];
    if (then && FUNCTION.test(then.type)) result = returned(then);
    if (result?.type !== 'ObjectExpression') return { file };
    const keys = (result.properties as AstNode[]).map(property =>
      property.type === 'Property' ? keyOf(property) : undefined
    );
    return {
      file,
      ...(keys.includes(undefined)
        ? null
        : {
            provides: sortParts(
              keys.map(key => (key === 'default' ? 'Component' : key!))
            ),
          }),
    };
  };

  /** The file a value comes from; nothing when it is here or in a package. */
  const homeOf = async (code: Code): Promise<string | undefined> => {
    const node = unwrap(code.node);
    const root = rootOf(node);
    if (!root) return undefined;
    if (scopeOf(root, code.scope)) return undefined;
    const from = code.file.imported.get(root);
    if (!from?.to || from.to === ROUTES_MODULE) return undefined;
    const name =
      from.name === null && node.type === 'MemberExpression'
        ? memberOf(node)
        : from.name;
    return (name && (await declarationOf(from.to, name))?.file.path) || from.to;
  };

  type Read = { inside: Set<AstNode>; above: AstNode[] };

  const readRoute = async (code: Code, read: Read): Promise<RouteCode> => {
    const object = await valueOf(code);
    if (object.node.type !== 'ObjectExpression') return fail(code);

    const fields = new Map<string, Code>();
    const collect = async (from: Code) => {
      for (const property of from.node.properties as AstNode[]) {
        const here = { ...from, node: property };
        if (property.type === 'SpreadElement') {
          const more = await valueOf({
            ...from,
            node: property.argument as AstNode,
          });
          if (more.node.type !== 'ObjectExpression') fail(here);
          await collect(more);
          continue;
        }
        const key = keyOf(property);
        if (key === undefined) fail(here);
        fields.set(key!, { ...from, node: property.value as AstNode });
      }
    };
    await collect(object);
    for (const [key, value] of fields) {
      if (isUndefined(value)) fields.delete(key);
    }

    const route: RouteCode = {
      place: {
        file: object.file.path,
        line: lineAt(object.file.text, object.node.start),
        node: object.node,
      },
      parts: [],
    };
    const path = fields.get('path');
    if (path) route.path = (await stringOf(path)) ?? fail(path);
    for (const key of ['index', 'caseSensitive'] as const) {
      const field = fields.get(key);
      if (!field) continue;
      const { value } = (await valueOf(field)).node;
      if (typeof value !== 'boolean') fail(field);
      if (value) route[key] = true;
    }

    const files = new Map<string, RoutePart>();
    const inline: RoutePart = {
      file: object.file.path,
      provides: [],
      code: [],
    };
    for (const [key, field] of fields) {
      if (!ROUTE_PARTS.includes(key)) continue;
      const file = await homeOf(field);
      if (!file || file === object.file.path) {
        inline.provides!.push(key);
        inline.code!.push(field);
      } else {
        const part = files.get(file) || { file, provides: [] };
        part.provides!.push(key);
        files.set(file, part);
      }
    }
    const lazy = fields.get('lazy');
    const page = lazy && (await lazyPart(lazy));
    if (page) {
      const { provides = [] } = files.get(page.file) || {};
      files.set(page.file, {
        ...page,
        ...(page.provides && { provides: [...provides, ...page.provides] }),
      });
    }
    route.parts = [...(inline.code!.length ? [inline] : []), ...files.values()];
    for (const part of route.parts) {
      if (part.provides) part.provides = sortParts(part.provides);
    }

    const children = fields.get('children');
    if (children) route.children = await readRoutes(children, read);
    return route;
  };

  const readRoutes = async (code: Code, read: Read): Promise<RouteCode[]> => {
    const array = await valueOf(code);
    if (array.node.type !== 'ArrayExpression') return fail(code);
    if (read.above.includes(array.node)) return fail(code, 'has itself inside');
    if (read.above.length) read.inside.add(array.node);
    const inner = { ...read, above: [...read.above, array.node] };
    const routes: RouteCode[] = [];
    for (const element of array.node.elements as (AstNode | null)[]) {
      if (element?.type === 'SpreadElement') {
        const node = element.argument as AstNode;
        routes.push(...(await readRoutes({ ...array, node }, inner)));
      } else {
        routes.push(
          await readRoute({ ...array, node: element || array.node }, inner)
        );
      }
    }
    return routes;
  };

  /** `createBrowserRouter`, called as itself or as `router.createBrowserRouter`. */
  const createdBy = ({ file, node }: Code) => {
    if (node.type !== 'CallExpression') return undefined;
    const callee = unwrap(node.callee as AstNode);
    const from = file.imported.get(rootOf(callee) || '');
    if (!from || !PACKAGES.includes(from.specifier)) return undefined;
    const name =
      callee.type === 'MemberExpression' ? memberOf(callee) : from.name;
    return name && CREATE.test(name) ? name : undefined;
  };

  /** The local names of the type `RouteObject`. */
  const typeNames = (file: SourceFile) =>
    file
      .body()
      .flatMap(node =>
        node.type === 'ImportDeclaration' &&
        PACKAGES.includes((node.source as AstNode).value as string)
          ? (node.specifiers as AstNode[])
              .filter(
                ({ imported }) => nameOf(imported as AstNode) === 'RouteObject'
              )
              .map(({ local }) => nameOf(local as AstNode)!)
          : []
      );

  /** `const routes: RouteObject[] = …` and `… satisfies RouteObject[]`. */
  const typedArray = ({ file, node }: Code, types: string[]) => {
    if (node.type !== 'VariableDeclarator' || !node.init) return undefined;
    const init = node.init as AstNode;
    const annotation =
      ((node.id as AstNode).typeAnnotation as AstNode | null) ||
      (/^TS(?:As|Satisfies)/.test(init.type)
        ? (init.typeAnnotation as AstNode)
        : null);
    if (!annotation) return undefined;
    const type = file.text
      .slice(annotation.start, annotation.end)
      .replace(/^\s*:|\breadonly\b|\s/g, '');
    return types.some(name =>
      [`${name}[]`, `Array<${name}>`, `ReadonlyArray<${name}>`].includes(type)
    )
      ? init
      : undefined;
  };

  /** The `basename` the app gives, `/` without one. */
  const basenameOf = async (options: Code | undefined) => {
    if (!options) return '/';
    const value = await valueOf(options);
    if (isUndefined(value)) return '/';
    const unknown = () => {
      gaps.add(
        `${at(options)} may have a basename that is not written out in the code: give the address without it`
      );
      return '/';
    };
    if (value.node.type !== 'ObjectExpression') return unknown();
    const { properties } = value.node as unknown as { properties: AstNode[] };
    const field = fieldOf(value, 'basename');
    if (!field) {
      return properties.every(node => keyOf(node) !== undefined)
        ? '/'
        : unknown();
    }
    const { node } = await valueOf(field);
    const text = field.file.text.slice(node.start, node.end);
    const basename =
      text === 'import.meta.env.BASE_URL'
        ? config.base
        : ((await stringOf(field)) ?? (isUndefined(field) ? '/' : unknown()));
    return `/${basename.replace(/^\/+|\/+$/g, '')}`;
  };

  /**
   * The routers of these files. `ownRoutes` is the router of `routes.ts`: it
   * gets the options the app gives with those routes.
   */
  const readRouters = async (files: string[], ownRoutes?: RouterCode) => {
    type Found = RouterCode & { array: Code; made: boolean };
    const found = new Map<AstNode, Found>();
    const given: Code[] = [];

    for (const path of files) {
      const file = await load(path);
      if (!MENTIONS.test(file.text)) continue;
      const types = typeNames(file);
      const calls: { name: string; code: Code }[] = [];
      const arrays: Code[] = [];
      walkFile(file, code => {
        const name = createdBy(code);
        if (name) calls.push({ name, code });
        const array = types.length && typedArray(code, types);
        if (array) arrays.push({ ...code, node: array });
      });

      for (const { name, code } of calls) {
        const [first, second] = (code.node.arguments as AstNode[]).map(
          node => ({ ...code, node })
        );
        if (!first) continue;
        let routes: Code | undefined = first;
        let options: Code | undefined = second;
        if (name === 'createRouter') {
          options = first;
          const value = await valueOf(first);
          routes =
            value.node.type === 'ObjectExpression'
              ? fieldOf(value, 'routes')
              : undefined;
          if (!routes) {
            given.push(first);
            continue;
          }
        }
        const array = await valueOf(routes);
        const from = array.file.imported.get(nameOf(array.node) || '');
        const hash = name === 'createHashRouter';
        if (from?.to === ROUTES_MODULE && ownRoutes) {
          ownRoutes.hash ||= hash;
          const basename = await basenameOf(options);
          if (basename !== '/') ownRoutes.basename = basename;
        } else if (array.node.type === 'ArrayExpression') {
          const basename = await basenameOf(options);
          const known = found.get(array.node);
          if (known) {
            known.hash ||= hash;
            if (basename !== '/') known.basename = basename;
          } else {
            found.set(array.node, {
              source: at(array),
              routes: [],
              basename,
              hash,
              array,
              made: true,
            });
          }
        } else if (isParameter(array)) given.push(routes);
        else fail(routes);
      }

      for (const typed of arrays) {
        const array = await valueOf(typed);
        if (array.node.type !== 'ArrayExpression') {
          if (!isParameter(array)) fail(typed);
        } else if (!found.has(array.node)) {
          found.set(array.node, {
            source: at(array),
            routes: [],
            basename: '/',
            hash: false,
            array,
            made: false,
          });
        }
      }
    }

    const inside = new Set<AstNode>();
    for (const router of found.values()) {
      router.routes = await readRoutes(router.array, { inside, above: [] });
    }
    // An array inside another one is not a router of its own, unless one is
    // made from it.
    const routers = [...found.values()].filter(
      ({ array, made, routes }) =>
        made || (routes.length && !inside.has(array.node))
    );
    if (given.length && !routers.length && !ownRoutes) {
      fail(given[0], 'gets its routes from another function');
    }
    return routers.map(
      ({ source, routes, basename, hash }): RouterCode => ({
        source,
        routes,
        basename,
        hash,
      })
    );
  };

  /** A parameter of the function around it: the routes come from its caller. */
  const isParameter = ({ node, scope }: Code) => {
    const name = nameOf(node);
    const owner = name && scopeOf(name, scope);
    return !!owner && !!owner.up && !owner.names.get(name);
  };

  /**
   * Where code written in a route object leads: the imports it uses, also
   * through other names of its file. Not into the nodes of `skip`.
   */
  const linksOf = async (codes: Code[], skip?: Set<AstNode>) => {
    const links: Link[] = [];
    const nodes: Code[] = [];
    const seen = new Set<string>();
    const dynamic: Code[] = [];
    const visit = (start: Code) => {
      nodes.push(start);
      walk(start, code => {
        const { file, node } = code;
        if (skip?.has(node)) return false;
        if (node.type === 'ImportExpression') dynamic.push(code);
        const name = nameOf(node);
        if (!name || seen.has(name)) return undefined;
        const top = topScope(file);
        const value = top.names.get(name);
        const from = file.imported.get(name);
        if (!value && !from) return undefined;
        seen.add(name);
        if (value) visit({ file, node: value, scope: top });
        else
          links.push({
            to: from!.to,
            names: from!.name === null ? null : [from!.name],
          });
        return undefined;
      });
    };
    codes.forEach(visit);
    for (const code of dynamic) {
      const specifier = await stringOf({
        ...code,
        node: code.node.source as AstNode,
      });
      const to =
        specifier && (await resolve(specifier, code.file.path, () => {}));
      if (to) links.push({ to, names: null });
    }
    if (codes.length) {
      // `import './setup'` runs with the file, whichever route is shown.
      links.push(
        ...codes[0].file.imports.filter(({ names }) => names && !names.length)
      );
    }
    return { links, nodes };
  };

  /**
   * Where a file that writes route objects leads besides them: the code that
   * runs with it, such as `<RouterProvider>` in the same file, and the call
   * that makes the router.
   */
  const linksBesides = async (file: SourceFile, routes: Set<AstNode>) => {
    const scope = topScope(file);
    const codes = file
      .body()
      .map(node => ({ file, node, scope }))
      .filter(code => {
        const { type, declaration } = code.node;
        if (type === 'ImportDeclaration') return false;
        if (!declaration && !/Declaration$/.test(type)) return true;
        let makes = false;
        walk(code, inner => {
          makes ||= routes.has(inner.node) || !!createdBy(inner);
        });
        return makes;
      });
    return (await linksOf(codes, routes)).links;
  };

  /** The AI tools that code registers, by name, in the order of the source. */
  const toolsIn = async (codes: Code[]) => {
    const names = new Set<string>();
    const unknown = ({ file, node }: Code) =>
      names.add(`(see line ${lineAt(file.text, node.start)})`);

    const addTool = async (code: Code) => {
      const tool = await valueOf(code);
      const field =
        tool.node.type === 'ObjectExpression' && fieldOf(tool, 'name');
      const name = field && (await stringOf(field));
      if (name) names.add(name);
      else unknown(code);
    };

    /** The tools of `defineRouteAgent({ actions: [...] })`. */
    const addHandle = async (code: Code) => {
      const handle = await valueOf(code);
      if (handle.node.type !== 'ObjectExpression') return unknown(code);
      const properties = handle.node.properties as AstNode[];
      const field = fieldOf(handle, 'actions');
      if (!field) {
        return properties.every(node => keyOf(node)) || unknown(code);
      }
      const actions = await valueOf(field);
      if (actions.node.type !== 'ArrayExpression') return unknown(field);
      for (const node of actions.node.elements as AstNode[]) {
        await addTool({ ...actions, node });
      }
      return undefined;
    };

    const found: (() => Promise<unknown>)[] = [];
    for (const start of codes) {
      walk(start, code => {
        const { file, node } = code;
        if (node.type !== 'CallExpression') return;
        const callee = unwrap(node.callee as AstNode);
        const from = file.imported.get(rootOf(callee) || '');
        const name =
          callee.type === 'MemberExpression' ? memberOf(callee) : from?.name;
        const place = TOOLS[`${from?.specifier} ${name}`];
        const argument = (node.arguments as AstNode[])[place];
        if (!argument) return;
        const given = { ...code, node: argument };
        found.push(() =>
          name === 'defineRouteAgent' ? addHandle(given) : addTool(given)
        );
      });
    }
    for (const add of found) await add();
    return [...names];
  };

  const toolsOfFile = async (path: string) => {
    const file = await load(path);
    if (
      !/\bagentAction\b|\bregisterAgentTool\b|\bdefineRouteAgent\b/.test(
        file.text
      )
    )
      return [];
    return toolsIn(
      file.body().map(node => ({ file, node, scope: topScope(file) }))
    );
  };

  return {
    readRouters,
    partsOf,
    linksOf,
    linksBesides,
    toolsIn,
    toolsOfFile,
  };
};
