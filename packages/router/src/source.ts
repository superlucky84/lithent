// Reads the app's files without running them, for `lithent-router routes`
// (docs/ax-dx DC-4): what a file imports and exports, and every file it leads
// to. Names are found the way the app's Vite config finds them.

import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';
import {
  BuildEnvironment,
  createIdResolver,
  createLogger,
  normalizePath,
  parseSync,
} from 'vite';
import type { ResolvedConfig } from 'vite';
import type { AstNode } from './split-route';

/** The routes of `routes.ts`, as the app imports them. */
export const ROUTES_MODULE = 'virtual:lithent-router/routes';

/** A module, and what is taken from it: `null` is everything. */
export type Link = {
  /** The file, `ROUTES_MODULE`, or nothing for a package. */
  to?: string;
  names: string[] | null;
};

/** Where an imported name comes from; `name` is `null` for `* as a`. */
export type Imported = { specifier: string; to?: string; name: string | null };

export type SourceFile = {
  path: string;
  text: string;
  /** `import` statements, `import()` and `new URL()`; no names: for its effects. */
  imports: Link[];
  /** The local names of imports, with where they come from. */
  imported: Map<string, Imported>;
  /** `export { a as b } from './c'`, and the same in two statements. */
  reexports: Map<string, { to?: string; name: string | null }>;
  /** `export * from`. */
  stars: (string | undefined)[];
  /** The names this file exports itself. */
  exports: Set<string>;
  /** The names that are types. */
  types: Set<string>;
  /** Why the file could not be read. */
  error?: string;
  body: () => AstNode[];
};

const SCRIPT = /\.[cm]?[jt]sx?$/;

/** Files that are not scripts: how they name other files, and their comments. */
type Kind = { link: RegExp; comment: RegExp };
const STYLE: Kind = {
  // `@import "a"`, `@use "a"`, `composes: b from "a"` and `url(a)`.
  link: /(?:@(?:import|use|forward)\s+(?:\([^)\n]*\)\s*)?|\bfrom\s+)(['"])([^'"\n]+)\1|\burl\(\s*(?:(['"])([^'"\n]+)\3|([^\s'"()]+))\s*\)/g,
  comment: /\/\*[^]*?\*\/|^[ \t]*\/\/.*/gm,
};
const HTML: Kind = {
  link: /<(?:script|link|img|source|video|audio)\b[^>]*?\s(?:src|href|poster)\s*=\s*(['"])([^'"]+)\1/gi,
  comment: /<!--[^]*?-->/g,
};
const MARKDOWN: Kind = {
  link: /^(?:import|export)\s(?:[^'"\n]*?\sfrom\s*)?(['"])([^'"\n]+)\1/gm,
  comment: /^(`{3,}|~{3,})[^]*?^\1/gm,
};
const KINDS: Record<string, Kind> = {
  ...Object.fromEntries(
    ['.css', '.less', '.sass', '.scss', '.styl', '.pcss'].map(extension => [
      extension,
      STYLE,
    ])
  ),
  '.html': HTML,
  '.md': MARKDOWN,
  '.mdx': MARKDOWN,
};
const HTML_SCRIPT = /<script\b[^>]*>([^]*?)<\/script>/gi;

/** A string without `${}`. A `$` alone is part of a route file's name. */
const STRING = /(?:'([^'\n]*)'|"([^"\n]*)"|`((?:[^`$]|\$(?!\{))*)`)/.source;
const WHOLE_STRING = new RegExp(`^${STRING}$`);
const NEW_URL = new RegExp(
  `\\bnew\\s+URL\\(\\s*${STRING}\\s*,\\s*import\\.meta\\.url\\s*,?\\s*\\)`,
  'g'
);
const languageOf = (file: string) =>
  /\.[cm]?ts$/.test(file) ? 'ts' : file.endsWith('.tsx') ? 'tsx' : 'jsx';

/** Why a name was not found, when it looks like one that a plugin finds. */
export const hintFor = (specifier: string) =>
  /^[./]/.test(specifier)
    ? ''
    : ' (a name that only a plugin knows is not followed: use resolve.alias or resolve.tsconfigPaths)';

export const lineAt = (text: string, offset: number) =>
  text.slice(0, offset).split('\n').length;

/**
 * Says at each file whether the way goes on. A way has marks, one bit each, to
 * tell where it came through: the gate gives them for what is behind the file,
 * or nothing to stop there.
 */
export type Gate = (path: string, marks: bigint) => bigint | undefined;

/**
 * The files of an app. Written out: the types of Vite would be in the
 * declarations otherwise, where CommonJS code cannot import them.
 */
export type Source = {
  /** The project, as a real path. */
  root: string;
  real: (file: string) => string;
  show: (file: string) => string;
  load: (path: string) => Promise<SourceFile>;
  resolve: (
    specifier: string,
    importer: string,
    missing: () => void
  ) => Promise<string | undefined>;
  declarationOf: (
    path: string,
    name: string
  ) => Promise<{ file: SourceFile; name: string | null } | null | undefined>;
  follow: (links: Link[], gate?: Gate, marks?: bigint) => Promise<Set<string>>;
  reach: (path: string) => Promise<Set<string>>;
  gaps: Map<string, string | null>;
};

/**
 * `routeFiles` gives the files behind `ROUTES_MODULE`, for a file that imports
 * the routes of the app.
 */
export const createSource = (
  config: ResolvedConfig,
  routeFiles: () => string[] = () => []
): Source => {
  const real = (file: string) => {
    try {
      return normalizePath(realpathSync.native(file));
    } catch {
      return normalizePath(file);
    }
  };
  const root = real(config.root);
  /** A file as the answers name it. */
  const show = (file: string) => normalizePath(relative(root, file));

  // Quiet: in a build Vite warns about every Node module that is imported, also
  // by the files of the server, which are read here too.
  const environment = new BuildEnvironment('client', {
    ...config,
    logger: createLogger('silent'),
  });
  const resolveId = createIdResolver(config);
  const empty = (path: string, text = ''): SourceFile => ({
    path,
    text,
    imports: [],
    imported: new Map(),
    reexports: new Map(),
    stars: [],
    exports: new Set(),
    types: new Set(),
    body: () => [],
  });
  const files = new Map<string, Promise<SourceFile>>([
    [
      ROUTES_MODULE,
      Promise.resolve({
        ...empty(ROUTES_MODULE),
        exports: new Set(['default']),
        get imports() {
          return routeFiles().map(to => ({ to, names: null }));
        },
      }),
    ],
  ]);
  /**
   * What could not be followed, and in which file: an answer that comes from
   * that file may miss something. Without a file it is about every answer.
   */
  const gaps = new Map<string, string | null>();

  const nearResolvers = new Map<string, typeof resolveId>();

  const find = (
    specifier: string,
    importer: string,
    resolver = resolveId
  ): Promise<string | undefined> =>
    resolver(environment, specifier, importer).catch(() => undefined);

  /**
   * The project file a specifier names. Nothing for a package, a module of
   * Node and a virtual module, which lead to no file of the app.
   */
  const resolve = async (
    specifier: string,
    importer: string,
    missing: () => void,
    resolver?: typeof resolveId
  ) => {
    if (specifier === ROUTES_MODULE) return ROUTES_MODULE;
    if (/^(?:virtual|data|https?):|^\0|^\/\//.test(specifier)) return undefined;
    const id = await find(specifier, importer, resolver);
    if (!id) {
      missing();
      return undefined;
    }
    const file = id.replace(/[?#].*$/, '');
    if (!isAbsolute(file) || normalizePath(file).includes('/node_modules/')) {
      return undefined;
    }
    return real(file);
  };

  const readScript = async (path: string, text: string) => {
    const file: SourceFile = {
      ...empty(path, text),
      body: () => result.program.body as unknown as AstNode[],
    };
    const gap = (offset: number, what: string) =>
      gaps.set(`${show(path)}:${lineAt(text, offset)} ${what}`, path);
    const result = parseSync(path, text, {
      lang: languageOf(path),
      sourceType: 'module',
      preserveParens: false,
    });
    const error = result.errors.find(({ severity }) => severity === 'Error');
    if (error) {
      file.error = `${show(path)}:${lineAt(text, error.labels[0]?.start ?? 0)} does not parse: ${error.message}`;
      gaps.set(file.error, path);
      return file;
    }
    const { staticImports, staticExports, dynamicImports, importMetas } =
      result.module;
    const to = (specifier: string, offset: number) =>
      resolve(specifier, path, () =>
        gap(
          offset,
          `imports "${specifier}", which was not found${hintFor(specifier)}`
        )
      );

    for (const { moduleRequest, entries, start } of staticImports) {
      const values = entries.filter(({ isType }) => !isType);
      if (entries.length && !values.length) continue;
      const target = await to(moduleRequest.value, start);
      const names = values.map(({ importName, localName }) => {
        const name =
          importName.kind === 'Default'
            ? 'default'
            : importName.kind === 'Name'
              ? importName.name!
              : null;
        file.imported.set(localName.value, {
          specifier: moduleRequest.value,
          to: target,
          name,
        });
        return name;
      });
      file.imports.push({
        to: target,
        names: names.includes(null) ? null : (names as string[]),
      });
    }

    /** The local names in `export { a as b }` without `from`, by the name outside. */
    let locals: Map<string, string> | undefined;
    const localOf = (name: string) => {
      locals ||= new Map(
        file
          .body()
          .filter(
            node => node.type === 'ExportNamedDeclaration' && !node.source
          )
          .flatMap(node => node.specifiers as Record<string, AstNode>[])
          .map(({ exported, local }) => [
            (exported.name ?? exported.value) as string,
            local.name as string,
          ])
      );
      return locals.get(name);
    };
    for (const entry of staticExports.flatMap(({ entries }) => entries)) {
      const { moduleRequest, importName, exportName, localName } = entry;
      const name = exportName.kind === 'Default' ? 'default' : exportName.name;
      if (entry.isType) {
        if (name) file.types.add(name);
        continue;
      }
      // `import a from './a'; export { a }` passes a name on too. The parser
      // gives its module as in `export { a } from './a'`, which has no default.
      const local = localName.name ?? (name && localOf(name));
      const passed = local && file.imported.get(local);
      if (passed) file.reexports.set(name!, passed);
      else if (!moduleRequest) file.exports.add(name!);
      else {
        const target = await to(moduleRequest.value, entry.start);
        if (!name) file.stars.push(target);
        else file.reexports.set(name, { to: target, name: importName.name });
      }
    }

    for (const { moduleRequest, start } of dynamicImports) {
      const code = text.slice(moduleRequest.start, moduleRequest.end);
      const literal = WHOLE_STRING.exec(code);
      if (literal) {
        const specifier = literal[1] ?? literal[2] ?? literal[3];
        file.imports.push({ to: await to(specifier, start), names: null });
      } else gap(start, 'has an import() of a computed name');
    }

    for (const { start, end } of importMetas) {
      if (/^\s*\.\s*glob\b/.test(text.slice(end, end + 20))) {
        gap(start, 'has an import.meta.glob()');
      }
    }
    for (const match of text.matchAll(NEW_URL)) {
      const inside = (offset: number) =>
        offset > match.index && offset < match.index + match[0].length;
      if (!importMetas.some(({ start }) => inside(start))) continue;
      const specifier = match[1] ?? match[2] ?? match[3];
      // A folder or a file of the server too: no gap when nothing is there.
      const to = await resolve(specifier, path, () => {});
      file.imports.push({ to, names: null });
    }
    return file;
  };

  /** Finds the names in a stylesheet or a page as Vite does: `a.css` is `./a.css`. */
  const nearResolver = (extension: string) => {
    let resolver = nearResolvers.get(extension);
    if (!resolver) {
      const sass = /^\.s[ac]ss$/.test(extension);
      resolver = createIdResolver(config, {
        extensions: [extension, ...(sass ? ['.scss', '.sass'] : []), '.css'],
        mainFields: ['style'],
        conditions: ['style'],
        tryIndex: sass,
        tryPrefix: sass ? '_' : undefined,
        preferRelative: true,
      });
      nearResolvers.set(extension, resolver);
    }
    return resolver;
  };

  /** A stylesheet, a page or markdown, and any other file, which names none. */
  const readOther = async (path: string): Promise<SourceFile> => {
    const extension = path.slice(path.lastIndexOf('.'));
    const kind = KINDS[extension];
    if (!kind) return empty(path);

    const text = readFileSync(path, 'utf8');
    const file = empty(path, text);
    const gap = (offset: number, what: string) =>
      gaps.set(`${show(path)}:${lineAt(text, offset)} ${what}`, path);
    // Comments become spaces, so that every line keeps its number.
    const code = text.replace(kind.comment, comment =>
      comment.replace(/[^\n]/g, ' ')
    );
    for (const match of code.matchAll(kind.link)) {
      const name = match[2] ?? match[4] ?? match[5];
      if (/^(?:#(?!\{)|sass:)/.test(name)) continue;
      const specifier = name.replace(/[?#].*$/, '');
      const { publicDir } = config;
      if (
        specifier[0] === '/' &&
        publicDir &&
        existsSync(join(publicDir, specifier))
      ) {
        continue;
      }
      const to = await resolve(
        specifier,
        path,
        () => gap(match.index, `names "${name}", which was not found`),
        kind === MARKDOWN ? undefined : nearResolver(extension)
      );
      file.imports.push({ to, names: null });
    }
    for (const match of kind === HTML ? code.matchAll(HTML_SCRIPT) : []) {
      if (/\bimport\b/.test(match[1])) {
        gap(match.index, 'has a script with imports in the page');
      }
    }
    return file;
  };

  /** Reads a file once. `path` is a real path: see `real`. */
  const load = (path: string) => {
    let file = files.get(path);
    if (!file) {
      file = SCRIPT.test(path)
        ? readScript(path, readFileSync(path, 'utf8'))
        : readOther(path);
      files.set(path, file);
    }
    return file;
  };

  /**
   * The file that declares a name another file exports, through every file
   * that passes it on. Nothing when the name comes from a package, and `null`
   * for a type: an import of it is not there when the app runs.
   */
  const declarationOf = async (
    path: string,
    name: string,
    passed: SourceFile[] = []
  ): Promise<{ file: SourceFile; name: string | null } | null | undefined> => {
    const file = await load(path);
    if (passed.includes(file)) return undefined;
    passed.push(file);
    const next = file.reexports.get(name);
    if (next) {
      if (!next.to) return undefined;
      if (next.name === null) return { file: await load(next.to), name: null };
      return declarationOf(next.to, next.name, passed);
    }
    if (file.exports.has(name)) return { file, name };
    if (file.types.has(name)) return null;
    if (!file.stars.length) return { file, name };
    let result: null | undefined;
    // `export *` passes on every name but the default.
    for (const star of name === 'default' ? [] : file.stars) {
      if (!star) continue;
      const branch = [...passed];
      const found = await declarationOf(star, name, branch);
      if (found === null) result = null;
      if (!found) continue;
      if (found.name === null || found.file.exports.has(found.name)) {
        passed.push(...branch.slice(passed.length));
        return found;
      }
    }
    return result;
  };

  /** The links of a file whose code runs; `all`: everything it exports is used. */
  const linksOf = async (path: string, all: boolean): Promise<Link[]> => {
    const { imports, reexports, stars } = await load(path);
    if (!all) return imports;
    return [
      ...imports,
      ...[...reexports.values()].map(({ to, name }) => ({
        to,
        names: name === null ? null : [name],
      })),
      ...stars.map(to => ({ to, names: null })),
    ];
  };

  type Taken = {
    /** The files that only pass the name on, with what they run. */
    passed: { path: string; links: Link[] }[];
    /** The file that declares it; `all` for `export * as name`. */
    declared?: { path: string; all: boolean };
  };
  /** What one name of a file leads to. */
  const take = async (path: string, name: string): Promise<Taken> => {
    const files: SourceFile[] = [];
    const declared = await declarationOf(path, name, files);
    // A type is not there when the app runs.
    if (declared === null) return { passed: [] };
    return {
      passed: files
        .filter(file => file !== declared?.file)
        .map(({ path, imports }) => ({
          path,
          // Not what else it passes on.
          links: imports.filter(({ names }) => names && !names.length),
        })),
      declared: declared && {
        path: declared.file.path,
        all: declared.name === null,
      },
    };
  };

  /**
   * What a link leads to: files, each with the links to follow from there.
   * Looked up once, however many ways go through it.
   */
  type Stop = { path: string; links: Link[] };
  const steps = new Map<Link, Stop[]>();
  const stops = new Map<string, Stop>();
  const stepOf = async (to: string, names: Link['names']) => {
    /** The same object for the same way into a file. */
    const stop = (way: string, path: string, links: Link[]) => {
      const key = `${way}\0${path}`;
      const known = stops.get(key) || { path, links };
      stops.set(key, known);
      return known;
    };
    const enter = async (path: string, all: boolean) =>
      stop(`${all}`, path, await linksOf(path, all));
    if (!names?.length) return [await enter(to, !names)];
    const step: Stop[] = [];
    for (const name of names) {
      const { passed, declared } = await take(to, name);
      for (const { path, links } of passed) {
        step.push(stop('passed', path, links));
      }
      if (declared) step.push(await enter(declared.path, declared.all));
    }
    return step;
  };

  /** Follows links and collects every file they lead to. */
  const follow = async (links: Link[], gate?: Gate, marks = 0n) => {
    const found = new Set<string>();
    /** The marks of the ways that came by. */
    const done = new Map<Stop, bigint[]>();
    const left = links.map(link => ({ link, marks }));
    for (let next = left.pop(); next; next = left.pop()) {
      const { link, marks } = next;
      if (!link.to) continue;
      let step = steps.get(link);
      if (!step) steps.set(link, (step = await stepOf(link.to, link.names)));
      for (const stop of step) {
        const before = done.get(stop);
        // A way with fewer marks went at least as far.
        if (before?.some(known => (known & marks) === known)) continue;
        const { path, links } = stop;
        const after = gate ? gate(path, marks) : marks;
        if (after === undefined) continue;
        if (before) before.push(marks);
        else done.set(stop, [marks]);
        found.add(path);
        for (const link of links) left.push({ link, marks: after });
      }
    }
    return found;
  };

  const reached = new Map<string, Promise<Set<string>>>();
  /** A file and every file it leads to. */
  const reach = (path: string) => {
    let files = reached.get(path);
    if (!files) {
      files = follow([{ to: path, names: null }]);
      reached.set(path, files);
    }
    return files;
  };

  return {
    root,
    real,
    show,
    load,
    resolve,
    declarationOf,
    follow,
    reach,
    gaps,
  };
};
