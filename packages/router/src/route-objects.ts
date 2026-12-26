// Reads route objects from the code of an app that gives them to a router
// itself (docs/ax-dx DC-4): the array of createBrowserRouter() and the like,
// and arrays of type `RouteObject[]`. Nothing of the app runs. What cannot be
// read for certain is an error with its place, not a part of the routes.

import type { ResolvedConfig } from 'vite';
import { createChanges } from './changes';
import {
  FUNCTION,
  NO_CODE,
  bind,
  createCodeReader,
  keyOf,
  memberOf,
  nameOf,
  rootOf,
  scopeOf,
  unwrap,
  usedBy,
} from './code';
import type { Code, Scope } from './code';
import type { AstNode } from './split-route';
import { ROUTES_MODULE, hintFor, lineAt } from './source';
import type { Imported, Link, Source, SourceFile } from './source';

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
  /** `lazy: () => import('a-package')`: a page that is no file of the app. */
  fromPackage?: { specifier: string; importer: string };
  children?: RouteCode[];
};

export type RouterCode = {
  /** The file of the routes, with the line in an app of route objects. */
  source: string;
  /** The module that has them: `ROUTES_MODULE` for `routes.ts`. */
  file: string;
  routes: RouteCode[];
  basename?: string;
  /** Where a `basename` may be given that the code does not write out. */
  basenameAt?: string;
  /** `createHashRouter()`: the address is behind the `#`. */
  hash: boolean;
};

const PACKAGES = ['@lithent/router', '@lithent/router/server'];
const CREATE =
  /^create(?:Router|BrowserRouter|HashRouter|MemoryRouter|StaticHandler)$/;
/** A file without one of these has no routes to read. */
const MENTIONS =
  /\bcreate(?:Browser|Hash|Memory)?Router\b|\bcreateStaticHandler\b|\bRouteObject\b/;

/** Without a name: `routes[i]`. */
const isItem = (name: string | undefined) => !name || /^\d+$/.test(name);
const ANSWER = new Set([
  ...ROUTE_PARTS,
  ...['path', 'index', 'caseSensitive', 'lazy', 'children', 'length'],
]);

/** The functions that register AI tools, and which argument describes them. */
const TOOLS: Record<string, number> = {
  'lithent/agent agentAction': 0,
  'lithent/agent registerAgentTool': 1,
  '@lithent/router/agent defineRouteAgent': 0,
};

/** Routes that the code does not spell out. */
class Unreadable extends Error {
  /** `at` is the place, `why` what is wrong there. */
  constructor(
    readonly at: string,
    readonly why: string
  ) {
    super(
      `Cannot read the routes at ${at}: ${why}.\n` +
        'The routes are read from the code without running the app, so that the answer is never a part of them. ' +
        'Write them as an array of objects, or list them in routes.ts with lithentRouter() from @lithent/router/vite.'
    );
  }
}

/** `scripts` are the files of the app that may use the routes. */
export const routeObjects = (
  source: Source,
  config: ResolvedConfig,
  scripts: string[]
) => {
  const { load, resolve, declarationOf, gaps } = source;
  const reader = createCodeReader(source);
  const { topScope, walk, walkFile, at, quote } = reader;
  const { usesOf } = createChanges(source, reader, scripts);

  /** The arrays and objects that the routes are made of. */
  const parts = new Set<AstNode>();
  /** What the app does with one of them. */
  const usesOfPart = (code: Code) => {
    parts.add(code.node);
    return usesOf(code, {
      mine: node => parts.has(node),
      matters: name => isItem(name) || ANSWER.has(name!),
      leadsOn: name => isItem(name) || name === 'children',
      isSafe: call => !!routerCall(call),
    });
  };

  const changes = new Map<AstNode, Promise<boolean>>();
  /** Whether other code changes an object, such as `const paths = {}`. */
  const isChanged = (code: Code) => {
    let changed = changes.get(code.node);
    if (!changed) {
      changed = usesOf(code).then(uses => !!uses.changed);
      changes.set(code.node, changed);
    }
    return changed;
  };
  const valueOf = (code: Code) => reader.valueOf(code, isChanged);
  const fieldOf = (code: Code, name: string) =>
    reader.fieldOf(code, name, isChanged);

  const fail = (code: Code, why = 'is not written out in the code'): never => {
    throw new Unreadable(at(code), `${quote(code)} ${why}`);
  };

  /** The array or object that code gives, whole; anything else is an error. */
  const literalOf = async (code: Code, type: string) => {
    const value = await valueOf(code);
    if (value.node.type !== type) return fail(code);
    const { changed, given } = await usesOfPart(value);
    if (changed) return fail(code, `is changed at ${at(changed)}`);
    for (const place of given) {
      gaps.set(
        `${at(place)} ${quote(place)} gets the routes, and may change them`,
        null
      );
    }
    return value;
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
      if (seen.has(from)) return;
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
  const lazyPart = async (
    code: Code
  ): Promise<RoutePart | Pick<Required<RouteCode>, 'fromPackage'>> => {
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
      fail(only, `names a file that was not found${hintFor(specifier)}`)
    );
    if (!file) return { fromPackage: { specifier, importer: fn.file.path } };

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
    if (!root || scopeOf(root, code.scope)) return undefined;
    const from = code.file.imported.get(root);
    if (!from?.to) return undefined;
    const name =
      from.name === null && node.type === 'MemberExpression'
        ? memberOf(node)
        : from.name;
    return (name && (await declarationOf(from.to, name))?.file.path) || from.to;
  };

  type Read = { inside: Set<AstNode>; above: AstNode[] };

  const readRoute = async (code: Code, read: Read): Promise<RouteCode> => {
    const object = await literalOf(code, 'ObjectExpression');

    const fields = new Map<string, Code>();
    const collect = async (from: Code) => {
      for (const property of from.node.properties as AstNode[]) {
        const here = { ...from, node: property };
        if (property.type === 'SpreadElement') {
          const node = property.argument as AstNode;
          await collect(await literalOf({ ...from, node }, 'ObjectExpression'));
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
    if (page && 'fromPackage' in page) route.fromPackage = page.fromPackage;
    else if (page) {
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
    const array = await literalOf(code, 'ArrayExpression');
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

  /** Imports of a function that makes a router, through a file of the app. */
  const passedOn = new Set<Imported>();
  const findPassedOn = async (file: SourceFile) => {
    for (const from of file.imported.values()) {
      const { to, name } = from;
      if (!to || !name || !CREATE.test(name)) continue;
      if ((await declarationOf(to, name)) === undefined) passedOn.add(from);
    }
  };

  /** The name of a function that makes a router: `createHashRouter`, `lib.createHashRouter`. */
  const makerOf = (file: SourceFile, node: AstNode) => {
    const value = unwrap(node);
    const from = file.imported.get(rootOf(value) || '');
    if (!from) return undefined;
    if (!PACKAGES.includes(from.specifier) && !passedOn.has(from)) {
      return undefined;
    }
    const name = memberOf(value) || from.name;
    return name && CREATE.test(name) ? name : undefined;
  };

  /**
   * A call that makes a router, and what it gives the function:
   * `createBrowserRouter(routes)`, or `recorder.connect(createBrowserRouter,
   * routes)`, where another function calls it.
   */
  const routerCall = ({ file, node }: Code) => {
    if (node.type !== 'CallExpression') return undefined;
    const given = node.arguments as AstNode[];
    for (const [i, value] of [node.callee as AstNode, ...given].entries()) {
      const name = makerOf(file, value);
      if (name && (!i || i < given.length)) {
        return { name, maker: unwrap(value), given: given.slice(i) };
      }
    }
    return undefined;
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

  /** The `basename` that the app gives, if it does. */
  const basenameOf = async (
    options: Code | undefined
  ): Promise<Pick<RouterCode, 'basename' | 'basenameAt'>> => {
    const value = options && (await valueOf(options));
    if (!value || isUndefined(value)) return {};
    const unknown = { basenameAt: at(options) };
    if (value.node.type !== 'ObjectExpression') return unknown;
    if (await isChanged(value)) return unknown;
    const field = await fieldOf(value, 'basename');
    if (!field) {
      const properties = value.node.properties as AstNode[];
      return properties.every(node => keyOf(node) !== undefined) ? {} : unknown;
    }
    const given = await valueOf(field);
    if (isUndefined(given)) return {};
    const text = given.file.text.slice(given.node.start, given.node.end);
    const basename =
      text === 'import.meta.env.BASE_URL' ? config.base : await stringOf(field);
    return basename == null
      ? unknown
      : { basename: `/${basename.replace(/^\/+|\/+$/g, '')}` };
  };

  /**
   * The routers of these files. `ownRoutes` is the router of `routes.ts`: it
   * gets the options the app gives with those routes.
   */
  const readRouters = async (
    files: string[],
    /** Whether a page of the app loads a file. */
    isLoaded: (file: string) => Promise<boolean>,
    ownRoutes?: RouterCode
  ) => {
    /** `by` is the file that makes the router. */
    type Found = RouterCode & { array: Code; by: string; made?: true };
    const found = new Map<AstNode, Found>();
    const unread: { by: string; error: Unreadable }[] = [];
    /** Goes on with the other routers when one cannot be read. */
    const attempt = async (by: string, read: () => Promise<void>) => {
      try {
        await read();
      } catch (error) {
        if (!(error instanceof Unreadable)) throw error;
        unread.push({ by, error });
      }
    };
    /** Routers whose routes are not where they are made, and why. */
    const given: [Code, string][] = [];
    const typed: Code[] = [];
    const BY_FUNCTION = 'gets its routes from another function';

    for (const path of files) {
      const file = await load(path);
      if (!MENTIONS.test(file.text)) continue;
      if (file.error) gaps.set(file.error, null);
      await findPassedOn(file);
      const types = typeNames(file);
      const calls: { name: string; given: Code[] }[] = [];
      const makers = new Set<AstNode>();
      walkFile(file, (code, parent) => {
        const { node } = code;
        if (NO_CODE.test(node.type)) return false;
        // `export { createBrowserRouter }`: see `findPassedOn`.
        if (
          node.type === 'ExportSpecifier' &&
          CREATE.test(nameOf(node.exported as AstNode) || '')
        ) {
          return false;
        }
        const call = routerCall(code);
        if (call) {
          makers.add(call.maker);
          const given = call.given.map(node => ({ ...code, node }));
          calls.push({ name: call.name, given });
        } else if (
          // `const make = isTest ? createMemoryRouter : createBrowserRouter`
          (node.type === 'MemberExpression' || usedBy(node, parent)) &&
          makerOf(file, node) &&
          !makers.has(node)
        ) {
          given.push([code, 'is not called with its routes here']);
          if (ownRoutes) ownRoutes.basenameAt ||= at(code);
        }
        const array = types.length && typedArray(code, types);
        if (array) typed.push({ ...code, node: array });
        return undefined;
      });

      for (const {
        name,
        given: [first, second],
      } of calls) {
        if (!first) continue;
        let routes: Code | undefined = first;
        let options: Code | undefined = second;
        if (name === 'createRouter') {
          options = first;
          const value = await valueOf(first);
          routes =
            value.node.type === 'ObjectExpression'
              ? await fieldOf(value, 'routes')
              : undefined;
          if (!routes) {
            given.push([first, BY_FUNCTION]);
            continue;
          }
        }
        const array = await valueOf(routes);
        const home = await homeOf(array);
        const hash = name === 'createHashRouter';
        const byFunction = isParameter(array);
        if (byFunction) given.push([routes, BY_FUNCTION]);
        if (ownRoutes && (byFunction || home === ROUTES_MODULE)) {
          ownRoutes.hash ||= hash;
          Object.assign(ownRoutes, await basenameOf(options));
        } else if (array.node.type === 'ArrayExpression') {
          const basename = await basenameOf(options);
          const known = found.get(array.node);
          if (known) {
            known.hash ||= hash;
            Object.assign(known, basename);
          } else {
            found.set(array.node, {
              source: at(array),
              file: array.file.path,
              routes: [],
              ...basename,
              hash,
              array,
              by: path,
              made: true,
            });
          }
        } else if (!byFunction) {
          const unknown = routes;
          await attempt(path, async () => fail(unknown));
        }
      }
    }

    // Arrays by their type, for a router whose routes come through a function.
    if (given.length || (!found.size && !ownRoutes)) {
      for (const code of typed) {
        const array = await valueOf(code);
        const by = code.file.path;
        if (array.node.type !== 'ArrayExpression') {
          if (!isParameter(array)) await attempt(by, async () => fail(code));
        } else if (!found.has(array.node)) {
          found.set(array.node, {
            source: at(array),
            file: array.file.path,
            routes: [],
            hash: false,
            array,
            by,
          });
        }
      }
    }

    const inside = new Set<AstNode>();
    for (const router of found.values()) {
      await attempt(router.by, async () => {
        router.routes = await readRoutes(router.array, { inside, above: [] });
      });
    }
    // An array inside another one is a part of it, unless a router is made of it.
    const routers = [...found.values()].filter(
      ({ array, made, routes }) =>
        routes.length && (made || !inside.has(array.node))
    );
    // A router of a story or a test helper does not stop the answer about the
    // app: the routes of the app are read as a whole.
    let isAppRead = !!ownRoutes;
    for (const { by } of isAppRead ? [] : routers) {
      isAppRead ||= await isLoaded(by);
    }
    for (const { by, error } of unread) {
      if (!ownRoutes && (!isAppRead || (await isLoaded(by)))) throw error;
      gaps.set(`${error.at} ${error.why}`, null);
    }
    if (!ownRoutes && !routers.some(({ made }) => !made)) {
      for (const [code, why] of given) {
        if (!routers.length) fail(code, why);
        gaps.set(`${at(code)} ${quote(code)} ${why}`, null);
      }
    }
    return routers as RouterCode[];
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
      walk(start, (code, parent) => {
        const { file, node } = code;
        if (skip?.has(node)) return false;
        if (node.type === 'ImportExpression') dynamic.push(code);
        const name = usedBy(node, parent);
        if (!name || seen.has(name)) return undefined;
        const top = topScope(file);
        const owner = scopeOf(name, code.scope);
        if (owner && owner !== top) return undefined;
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
   * Where a file that writes route objects leads besides them: the call that
   * makes the router, `<RouterProvider>` in the same file. Not what only the
   * route objects use, such as a component of one route.
   */
  const linksBesides = async (file: SourceFile, routes: Set<AstNode>) => {
    const scope = topScope(file);
    const code = (node: AstNode) => ({ file, node, scope });
    const inRoutes = new Set(
      (await linksOf([...routes].map(code))).nodes.map(({ node }) => node)
    );
    const codes = file.body().flatMap(node => {
      if (node.type === 'ImportDeclaration') return [];
      const names: Scope['names'] = new Map();
      bind(node, names);
      const values = [...names.values()];
      if (!values.length || values.includes(null)) return [code(node)];
      const isExport = node.type.startsWith('Export');
      return (values as AstNode[])
        .filter(value => !inRoutes.has(value))
        .filter(value => isExport || !FUNCTION.test(value.type))
        .map(code);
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
        tool.node.type === 'ObjectExpression' && (await fieldOf(tool, 'name'));
      const name = field && (await stringOf(field));
      if (name) names.add(name);
      else unknown(code);
    };

    /** The tools of `defineRouteAgent({ actions: [...] })`. */
    const addHandle = async (code: Code) => {
      const handle = await valueOf(code);
      if (handle.node.type !== 'ObjectExpression') return unknown(code);
      const properties = handle.node.properties as AstNode[];
      const field = await fieldOf(handle, 'actions');
      if (!field) {
        return properties.every(node => keyOf(node)) || unknown(code);
      }
      return addActions(field);
    };
    const addActions = async (code: Code): Promise<unknown> => {
      const actions = await valueOf(code);
      if (actions.node.type !== 'ArrayExpression') return unknown(code);
      for (const node of actions.node.elements as AstNode[]) {
        if (node.type === 'SpreadElement') {
          await addActions({ ...actions, node: node.argument as AstNode });
        } else await addTool({ ...actions, node });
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
        const name = memberOf(callee) || from?.name;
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
