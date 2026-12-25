// Reads the app's files without running them, for `lithent-router routes`
// (docs/ax-dx DC-4): what a file imports and exports, and every file it leads
// to. Names are found the way the app's Vite config finds them.

import { readFileSync, realpathSync } from 'node:fs';
import { isBuiltin } from 'node:module';
import { dirname, isAbsolute, relative } from 'node:path';
import {
  BuildEnvironment,
  createIdResolver,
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

export type SourceFile = {
  path: string;
  text: string;
  /** `import` statements, `import()` and `new URL()`; no names: for its effects. */
  imports: Link[];
  /** The local names of imports, with where they come from. */
  imported: Map<
    string,
    { specifier: string; to?: string; name: string | null }
  >;
  /** `export { a as b } from './c'`, and the same in two statements. */
  reexports: Map<string, { to?: string; name: string | null }>;
  /** `export * from`. */
  stars: (string | undefined)[];
  /** The names this file exports itself, types left out. */
  exports: Set<string>;
  /** Why the file could not be read. */
  error?: string;
  body: () => AstNode[];
};

const SCRIPT = /\.[cm]?[jt]sx?$/;
const STYLE = /\.(?:css|less|sass|scss|styl|pcss)$/;
const MARKDOWN = /\.mdx?$/;

/** A string without `${}`. A `$` alone is part of a route file's name. */
const STRING = /(?:'([^'\n]*)'|"([^"\n]*)"|`((?:[^`$]|\$(?!\{))*)`)/.source;
const WHOLE_STRING = new RegExp(`^${STRING}$`);
const NEW_URL = new RegExp(
  `\\bnew\\s+URL\\(\\s*${STRING}\\s*,\\s*import\\.meta\\.url\\s*,?\\s*\\)`,
  'g'
);
const STYLE_IMPORT = /@(?:import|use|forward)\s+(?:url\(\s*)?(['"])([^'"]+)\1/g;
const MARKDOWN_IMPORT =
  /^(?:import|export)\s(?:[^'"\n]*?\sfrom\s*)?(['"])([^'"\n]+)\1/gm;

const languageOf = (file: string) =>
  /\.[cm]?ts$/.test(file) ? 'ts' : file.endsWith('.tsx') ? 'tsx' : 'jsx';

export const lineAt = (text: string, offset: number) =>
  text.slice(0, offset).split('\n').length;

export type Source = ReturnType<typeof createSource>;

/**
 * `routeFiles` gives the files behind `ROUTES_MODULE`, for a file that imports
 * the routes of the app.
 */
export const createSource = (
  config: ResolvedConfig,
  routeFiles: () => string[] = () => []
) => {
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

  const environment = new BuildEnvironment('client', config);
  const resolveId = createIdResolver(config);
  const resolved = new Map<string, Promise<string | undefined>>();
  const files = new Map<string, Promise<SourceFile>>();
  /**
   * What could not be followed, and in which file: an answer that comes from
   * that file may miss something. Without a file it is about every answer.
   */
  const gaps = new Map<string, string | null>();

  const find = (specifier: string, importer: string) => {
    const near = /^[./]/.test(specifier) ? dirname(importer) : '';
    const key = `${near}\0${specifier}`;
    let found = resolved.get(key);
    if (!found) {
      found = resolveId(environment, specifier, importer).catch(
        () => undefined
      );
      resolved.set(key, found);
    }
    return found;
  };

  /**
   * The project file a specifier names. Nothing for a package, a module of
   * Node and a virtual module, which lead to no file of the app.
   */
  const resolve = async (
    specifier: string,
    importer: string,
    missing: () => void
  ) => {
    if (specifier === ROUTES_MODULE) return ROUTES_MODULE;
    if (/^(?:virtual|data|https?):|^\0|^\/\//.test(specifier)) return undefined;
    if (isBuiltin(specifier)) return undefined;
    const id = await find(specifier, importer);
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
      path,
      text,
      imports: [],
      imported: new Map(),
      reexports: new Map(),
      stars: [],
      exports: new Set(),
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
        gap(offset, `imports "${specifier}", which was not found`)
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

    for (const entry of staticExports.flatMap(({ entries }) => entries)) {
      const { moduleRequest, importName, exportName, localName, isType } =
        entry;
      if (isType) continue;
      const name = exportName.kind === 'Default' ? 'default' : exportName.name;
      if (moduleRequest) {
        const target = await to(moduleRequest.value, entry.start);
        if (!name) file.stars.push(target);
        else
          file.reexports.set(name, {
            to: target,
            name: importName.kind === 'Name' ? importName.name : null,
          });
        continue;
      }
      if (!name) continue;
      const source = file.imported.get(localName.name || '');
      if (source) file.reexports.set(name, source);
      else file.exports.add(name);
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
    if (importMetas.length) {
      for (const [, single, double, template] of text.matchAll(NEW_URL)) {
        const specifier = single ?? double ?? template;
        // A folder or a file of the server too: no gap when nothing is there.
        const target = await resolve(specifier, path, () => {});
        if (target) file.imports.push({ to: target, names: null });
      }
    }
    return file;
  };

  /** A stylesheet, a markdown page or any other file: the files it names. */
  const readOther = async (path: string): Promise<SourceFile> => {
    const style = STYLE.test(path);
    const text = style || MARKDOWN.test(path) ? readFileSync(path, 'utf8') : '';
    const imports: Link[] = [];
    for (const [, , specifier] of text.matchAll(
      style ? STYLE_IMPORT : MARKDOWN_IMPORT
    )) {
      let target: string | undefined;
      // In a stylesheet `a.css` is `./a.css`, and Sass leaves out `_` and `.scss`.
      const partial = specifier.replace(/([^/]+)$/, '_$1');
      const extension = path.slice(path.lastIndexOf('.'));
      const candidates = style
        ? [specifier, partial].flatMap(name =>
            [name, name + extension].flatMap(full =>
              full.startsWith('.') ? [full] : [`./${full}`, full]
            )
          )
        : [specifier];
      for (const candidate of candidates) {
        target ||= await resolve(candidate, path, () => {});
      }
      if (target) imports.push({ to: target, names: null });
      else if (specifier.startsWith('.')) {
        gaps.set(
          `${show(path)} imports "${specifier}", which was not found`,
          path
        );
      }
    }
    return {
      path,
      text,
      imports,
      imported: new Map(),
      reexports: new Map(),
      stars: [],
      exports: new Set(),
      body: () => [],
    };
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
   * that passes it on. Nothing when the name comes from a package.
   */
  const declarationOf = async (
    path: string,
    name: string,
    passed: SourceFile[] = []
  ): Promise<{ file: SourceFile; name: string | null } | undefined> => {
    const file = await load(path);
    if (passed.includes(file)) return undefined;
    passed.push(file);
    const next = file.reexports.get(name);
    if (next) {
      if (!next.to || next.to === ROUTES_MODULE) return undefined;
      if (next.name === null) return { file: await load(next.to), name: null };
      return declarationOf(next.to, next.name, passed);
    }
    if (file.exports.has(name) || !file.stars.length) return { file, name };
    for (const star of file.stars) {
      if (!star || name === 'default') continue;
      const branch = [...passed];
      const found = await declarationOf(star, name, branch);
      if (!found?.name || !found.file.exports.has(found.name)) continue;
      passed.push(...branch.slice(passed.length));
      return found;
    }
    return undefined;
  };

  /** Follows links and collects every file they lead to, `stop` left out. */
  const follow = async (links: Link[], stop: Set<string> = new Set()) => {
    const found = new Set<string>();
    const done = new Set<string>();

    /** A file whose code runs; `all` when everything it exports is used. */
    const enter = async (path: string, all: boolean): Promise<void> => {
      const key = `${all}\0${path}`;
      if (done.has(key) || stop.has(path)) return;
      done.add(key);
      found.add(path);
      const file = await load(path);
      for (const link of file.imports) await walk(link);
      if (!all) return;
      for (const { to, name } of file.reexports.values()) {
        await walk({ to, names: name === null ? null : [name] });
      }
      for (const to of file.stars) await walk({ to, names: null });
    };

    const walk = async ({ to, names }: Link): Promise<void> => {
      if (!to) return;
      if (to === ROUTES_MODULE) {
        if (stop.has(to)) return;
        found.add(to);
        for (const file of routeFiles()) await enter(file, true);
        return;
      }
      if (!names) return enter(to, true);
      if (!names.length) return enter(to, false);
      for (const name of names) {
        const key = `${name}\0${to}`;
        if (done.has(key)) continue;
        done.add(key);
        // A file that only passes the name on: not what else it passes on.
        const passed: SourceFile[] = [];
        const declared = await declarationOf(to, name, passed);
        for (const file of passed) {
          if (file === declared?.file || stop.has(file.path)) continue;
          found.add(file.path);
          for (const link of file.imports) {
            if (link.names && !link.names.length) await walk(link);
          }
        }
        if (declared) {
          await enter(declared.file.path, declared.name === null);
        }
      }
    };

    for (const link of links) await walk(link);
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
