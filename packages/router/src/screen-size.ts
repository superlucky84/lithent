// What the browser loads to open each screen of an app, and a limit for it
// (docs/ax-dx DC-6, DC-9, DC-10, #188). Works on the files that the build is
// about to write, for apps with `routes.ts` and with route objects.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress } from 'node:zlib';
import { isCSSRequest, minify, normalizePath } from 'vite';
import type { Plugin, ResolvedConfig, Rolldown } from 'vite';
import { explodeOptionalSegments, matchRoutes } from './match';
import { isScreen, readApp } from './read-app';
import type { Route } from './read-app';
import { patternOf } from './route-config';
import { ROUTES_MODULE } from './source';

export type ScreenSizeOptions = {
  /**
   * The most that the browser may load to open a screen: its JavaScript and
   * CSS, compressed with Brotli. A number of bytes, or text such as `'30 kB'`
   * (1 kB is 1,000 bytes, as in the output of Vite). The build fails above it.
   * Without a limit the build prints the size of every screen.
   */
  max?: number | string;
  /**
   * The limit of single screens, by the address of their route as
   * `lithent-router routes` shows it: `{ '/editor/:id': '120 kB' }`.
   */
  screens?: Record<string, number | string>;
};

type Bundle = Rolldown.OutputBundle;
type Chunk = Rolldown.OutputChunk & {
  viteMetadata?: { importedCss: Set<string> };
};
type Context = Rolldown.PluginContext;

type Screen = {
  address: string;
  /** The address, and the router when the app has several. */
  name: string;
  limit: number;
  bytes: number;
  /** The files that the browser loads. */
  files: Set<string>;
  /** The modules it starts from: the page first, the start of the app last. */
  roots: string[];
};

const NAME = 'lithent-screen-size';
const UNITS: Record<string, number> = { b: 1, kb: 1000, mb: 1_000_000 };

const bytesOf = (size: number | string, option: string) => {
  const [, amount, unit] =
    typeof size === 'number'
      ? [null, size, 'b']
      : /^\s*(\d+(?:\.\d+)?)\s*([km]?b)\s*$/i.exec(size) || [];
  const bytes = Number(amount) * UNITS[String(unit).toLowerCase()];
  if (!(bytes > 0)) {
    throw new Error(
      `screenSize(): ${option} is ${JSON.stringify(size)}, which is not a size. Give a number of bytes, or text such as '30 kB'.`
    );
  }
  return bytes;
};

/** Rounded up: a screen over its limit never looks like one at its limit. */
const kB = (bytes: number) => `${(Math.ceil(bytes / 10) / 100).toFixed(2)} kB`;

/** Lines of cells: numbers to the right, the rest to the left. */
const table = (rows: string[][]) => {
  const widths = rows[0].map((_, i) =>
    Math.max(...rows.map(row => row[i].length))
  );
  return rows.map(row =>
    `  ${row
      .map((cell, i) =>
        / kB$/.test(cell) ? cell.padStart(widths[i]) : cell.padEnd(widths[i])
      )
      .join('  ')}`.trimEnd()
  );
};

const compress = promisify(brotliCompress);
const brotli = async (code: string | Uint8Array) =>
  (await compress(code)).length;

/** Stops the build. The stack would be one of this plugin, not of the app. */
const stop = (context: Context, message: string): never =>
  context.error({ message, stack: '' });

/** The file of a module, without what a plugin adds to its name. */
const cleanId = (id: string) => id.replace(/[?#].*$/, '');

/** A download or an API: it answers without drawing a screen. */
const isResource = ({ parts, fromPackage }: Route) => {
  const provided = parts.map(({ provides }) => provides);
  if (fromPackage || provided.includes(undefined)) return false;
  const names = provided.flat();
  return (
    !names.includes('Component') &&
    (names.includes('loader') || names.includes('action'))
  );
};

/**
 * Every address of a router with the routes it shows, from the layout to the
 * page. The router itself picks them, with an address that no fixed segment of
 * the app has: a layout with an index route is never shown alone.
 */
const screensOf = (routes: Route[]) => {
  const patterns = new Set<string>();
  const visit = (route: Route) => {
    if (isScreen(route)) patterns.add(route.pattern);
    route.children?.forEach(visit);
  };
  routes.forEach(visit);
  const depth = Math.max(
    ...[...patterns].map(pattern => pattern.split('/').length)
  );
  const screens = new Map<string, Route[]>();
  for (const pattern of patterns) {
    for (const path of explodeOptionalSegments(pattern)) {
      const pathname = path
        .replace(/\/:[^/]+/g, '/~')
        .replace(/\*$/, Array(depth).fill('~').join('/'));
      const matches = matchRoutes(routes, { pathname });
      const leaf = matches?.at(-1)!.route;
      if (leaf?.pattern !== pattern) continue;
      if (isResource(leaf)) break;
      screens.set(
        pattern,
        matches!.map(({ route }) => route)
      );
      break;
    }
  }
  return screens;
};

/** The files of a build, by what the browser loads together. */
const filesOf = (bundle: Bundle, cssCodeSplit: boolean) => {
  const chunks = Object.values(bundle).filter(
    (output): output is Chunk => output.type === 'chunk'
  );
  /** With `build.cssCodeSplit: false` every page has the one stylesheet. */
  const everywhere = cssCodeSplit
    ? []
    : Object.values(bundle)
        .filter(
          output =>
            output.type === 'asset' && output.names.includes('style.css')
        )
        .map(({ fileName }) => fileName);

  /** Adds a chunk with all that it loads with it: its static imports and CSS. */
  const collect = (fileName: string, files: Set<string>) => {
    const chunk = bundle[fileName] as Chunk | undefined;
    if (!chunk || files.has(fileName)) return files;
    files.add(fileName);
    chunk.viteMetadata?.importedCss.forEach(css => files.add(css));
    chunk.imports.forEach(name => collect(name, files));
    return files;
  };

  /**
   * What the browser has loaded when a chunk runs: one answer for each entry
   * that leads there, also through `import()`.
   */
  const waysTo = (fileName: string) =>
    chunks
      .filter(({ isEntry }) => isEntry)
      .flatMap(entry => {
        const seen = new Set<string>();
        const queue = [collect(entry.fileName, new Set(everywhere))];
        for (const files of queue) {
          if (files.has(fileName)) {
            return { files, start: entry.facadeModuleId };
          }
          for (const name of files) {
            for (const next of (bundle[name] as Chunk).dynamicImports || []) {
              if (seen.has(next)) continue;
              seen.add(next);
              queue.push(collect(next, new Set(files)));
            }
          }
        }
        return [];
      });

  const sizes = new Map<string, Promise<number>>();
  const sizeOf = (fileName: string) => {
    let size = sizes.get(fileName);
    if (!size) {
      const output = bundle[fileName];
      size = brotli(output.type === 'chunk' ? output.code : output.source);
      sizes.set(fileName, size);
    }
    return size;
  };
  const sizeOfAll = async (files: Iterable<string>) =>
    (await Promise.all([...files].map(sizeOf))).reduce((sum, n) => sum + n, 0);

  return { chunks, collect, waysTo, sizeOf, sizeOfAll };
};

type Files = ReturnType<typeof filesOf>;

/** Names a module as a person knows it: a package, or a file of the app. */
const createNames = (root: string) => {
  const packages = new Map<string, { dir: string; name: string } | null>();
  /** The nearest package.json with a name: a package of the workspace. */
  const packageAt = (dir: string): { dir: string; name: string } | null => {
    let found = packages.get(dir);
    if (found === undefined) {
      const file = join(dir, 'package.json');
      const name =
        existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).name;
      const above = dirname(dir);
      found = name ? { dir, name } : above === dir ? null : packageAt(above);
      packages.set(dir, found);
    }
    return found;
  };
  return (id: string) => {
    const file = normalizePath(cleanId(id)).replace(/^\0/, '');
    const installed = file.split('/node_modules/');
    if (installed.length > 1) {
      return /^(?:@[^/]+\/)?[^/]+/.exec(installed.at(-1)!)![0];
    }
    if (file.startsWith(`${root}/`) || !existsSync(file)) {
      return file.replace(`${root}/`, '');
    }
    const owner = packageAt(dirname(file));
    // The root of a monorepo is no package that the app imports.
    return owner && !root.startsWith(`${normalizePath(owner.dir)}/`)
      ? owner.name
      : normalizePath(relative(root, file));
  };
};

/** How many parts of a screen the error names, and how many screens. */
const PARTS = 5;
const CAUSES = 3;

/** The code of one name in a screen: its size alone, and the way to it. */
type Part = { name: string; bytes: number; way: string };

/** Finds what makes a screen heavy: its largest packages, files and styles. */
const createParts = (
  context: Context,
  { chunks, sizeOf }: Files,
  isMinified: boolean,
  root: string
) => {
  const nameOf = createNames(root);
  const sizes = new Map<string, Promise<number>>();
  /** The size of code compressed alone. Nothing uses it there: it stays. */
  const sizeAlone = (code: string) => {
    let size = sizes.get(code);
    if (!size) {
      const small = isMinified
        ? minify('part.js', code, {
            module: true,
            compress: { unused: false },
            mangle: { toplevel: true },
          }).then(result => result.code || code)
        : Promise.resolve(code);
      size = small.then(brotli);
      sizes.set(code, size);
    }
    return size;
  };

  /** The names on the shortest way to every module, by static imports. */
  const waysFrom = (roots: string[]) => {
    const ways = new Map(roots.map(id => [id, [nameOf(id)]]));
    for (const [id, way] of ways) {
      for (const next of context.getModuleInfo(id)?.importedIds || []) {
        if (ways.has(next)) continue;
        const name = nameOf(next);
        ways.set(next, way.at(-1) === name ? way : [...way, name]);
      }
    }
    return ways;
  };

  return async ({ files, roots }: Screen): Promise<Part[]> => {
    const loaded = chunks.filter(({ fileName }) => files.has(fileName));
    const ways = waysFrom(roots);

    const scripts = new Map<string, { code: string[]; way: string[] }>();
    for (const { modules } of loaded) {
      // Two chunks may use one name for two things: each is compressed alone.
      const here = new Map<string, string>();
      for (const [id, { code }] of Object.entries(modules)) {
        if (!code) continue;
        const name = nameOf(id);
        here.set(name, `${here.get(name) || ''}${code}\n`);
        const script = scripts.get(name) || { code: [], way: [] };
        scripts.set(name, script);
        const way = ways.get(id) || [];
        if (!script.way.length || way.length < script.way.length) {
          script.way = way;
        }
      }
      for (const [name, code] of here) scripts.get(name)!.code.push(code);
    }
    const lengthOf = ({ code }: { code: string[] }) => code.join('').length;
    const parts = [...scripts]
      .sort(([, a], [, b]) => lengthOf(b) - lengthOf(a))
      // Longer code may compress better.
      .slice(0, 2 * PARTS)
      .map(async ([name, { code, way }]) => ({
        name,
        bytes: (await Promise.all(code.map(sizeAlone))).reduce((a, b) => a + b),
        way: way.length > 1 ? way.join(' → ') : '',
      }));

    const styles = [...files]
      .filter(name => !chunks.some(({ fileName }) => fileName === name))
      .map(async name => {
        const from = loaded
          .filter(({ viteMetadata }) => viteMetadata?.importedCss.has(name))
          .flatMap(({ moduleIds }) => moduleIds.filter(isCSSRequest));
        const way = [...new Set(from.map(nameOf))].join(', ');
        return { name, bytes: await sizeOf(name), way: way && `from ${way}` };
      });
    return (await Promise.all([...parts, ...styles]))
      .sort((a, b) => b.bytes - a.bytes)
      .slice(0, PARTS);
  };
};

/**
 * Checks what the browser loads to open each screen: the JavaScript and CSS of
 * the start of the app, the layouts and the page, compressed with Brotli. The
 * build fails when a screen is over its limit, and names what makes it heavy.
 * Code that an open screen loads with `import()` is not a part of it.
 *
 *   plugins: [screenSize({ max: '30 kB' })]
 *
 * Works for apps with `routes.ts` and for route objects given to
 * `createBrowserRouter()`. Changes nothing in the files of the build.
 */
export const screenSize = ({
  max,
  screens = {},
}: ScreenSizeOptions = {}): Plugin => {
  const limit = max === undefined ? Infinity : bytesOf(max, 'max');
  const limits = new Map(
    Object.entries(screens).map(([address, size]) => [
      patternOf('/', address),
      bytesOf(size, `screens['${address}']`),
    ])
  );
  let config: ResolvedConfig;
  /** Printed after Vite's own list of files. */
  let report = '';
  /** The outputs for old browsers that were not measured. */
  let skipped = 0;

  const measure = async (context: Context, files: Files) => {
    const { source, routers } = await readApp(config).catch(error =>
      stop(context, `Cannot measure the screens. ${error.message}`)
    );
    const { real, gaps } = source;
    const key = (id: string) => (/^\0/.test(id) ? id : real(cleanId(id)));

    /** The modules of the build, and the chunk of each one. */
    const ids = new Map<string, string>();
    for (const id of context.getModuleIds()) {
      if (!ids.has(key(id)) || cleanId(id) === id) ids.set(key(id), id);
    }
    const chunkOf = new Map<string, string>();
    for (const { fileName, moduleIds } of files.chunks) {
      for (const id of moduleIds) chunkOf.set(id, fileName);
    }
    // The chunk that `import()` loads, wherever the code itself went.
    for (const { fileName, facadeModuleId } of files.chunks) {
      if (facadeModuleId) chunkOf.set(facadeModuleId, fileName);
    }

    const pageIds = async (route: Route) => {
      const found = route.parts.map(({ file }) => ids.get(file));
      if (route.fromPackage) {
        const { specifier, importer } = route.fromPackage;
        found.push((await context.resolve(specifier, importer))?.id);
      }
      if (found.includes(undefined)) {
        const lost = [
          ...route.parts.map(({ file }) => source.show(file)),
          route.fromPackage?.specifier,
        ][found.indexOf(undefined)];
        stop(
          context,
          `Cannot measure ${route.pattern}: ${lost} is not in this build.`
        );
      }
      return found as string[];
    };

    const measured: Screen[] = [];
    const inBuild = routers.flatMap(router => {
      const id = ids.get(
        router.file === ROUTES_MODULE ? `\0${ROUTES_MODULE}` : router.file
      );
      const chunk = id && chunkOf.get(id);
      const ways = chunk ? files.waysTo(chunk) : [];
      return ways.length ? { router, ways } : [];
    });
    for (const { router, ways } of inBuild) {
      for (const [address, chain] of screensOf(router.routes)) {
        const pages: string[] = [];
        for (const route of chain) pages.unshift(...(await pageIds(route)));
        const all = await Promise.all(
          ways.map(async ({ files: before, start }) => {
            const loaded = new Set(before);
            for (const id of pages) {
              files.collect(chunkOf.get(id) || '', loaded);
            }
            return {
              address,
              name:
                inBuild.length > 1 ? `${address}  (${router.source})` : address,
              limit: limits.get(address) ?? limit,
              bytes: await files.sizeOfAll(loaded),
              files: loaded,
              roots: start ? [...pages, start] : pages,
            };
          })
        );
        // Several pages may start the same router: the heaviest one counts.
        measured.push(all.sort((a, b) => b.bytes - a.bytes)[0]);
      }
    }
    if (!measured.length) {
      stop(
        context,
        `This build has no screen to measure: no entry leads to ${routers.map(({ source }) => source).join(', ')}. ` +
          'Give screenSize() only to the build that makes the files for the browser.'
      );
    }
    const unread = [...gaps].flatMap(([gap, file]) => (file ? [] : gap));
    if (unread.length) {
      context.warn(
        ['Not every route may be measured:', ...unread].join('\n  ')
      );
    }
    return {
      screens: measured.sort(
        (a, b) => b.bytes - a.bytes || a.name.localeCompare(b.name, 'en')
      ),
      root: source.root,
    };
  };

  return {
    name: NAME,
    apply: 'build',
    applyToEnvironment: ({ config: { consumer } }) => consumer === 'client',
    configResolved(resolved) {
      config = resolved;
    },
    buildStart() {
      report = '';
      skipped = 0;
    },
    generateBundle: {
      // After Vite has put the last names into the files.
      order: 'post',
      async handler(options, bundle) {
        const { minify, cssCodeSplit, rolldownOptions } =
          this.environment.config.build;
        // @vitejs/plugin-legacy writes the app a second time for old browsers.
        // It says so to Vite on the config, which has no type for it.
        const { isOutputOptionsForLegacyChunks: isLegacy } = config as {
          isOutputOptionsForLegacyChunks?: (output: typeof options) => boolean;
        };
        // An app with no other files is measured by these.
        const outputs = [rolldownOptions.output].flat().length;
        if (isLegacy?.(options) && ++skipped < outputs) return;

        const files = filesOf(bundle, cssCodeSplit);
        const { screens, root } = await measure(this, files);

        const known = new Set(screens.map(({ address }) => address));
        const unknown = [...limits.keys()].filter(
          address => !known.has(address)
        );
        if (unknown.length) {
          stop(
            this,
            `screenSize() has a limit for ${unknown.join(', ')}, which is no screen of this build. ` +
              `The screens are ${[...known].join(', ')}.`
          );
        }

        const over = screens.filter(({ bytes, limit }) => bytes > limit);
        if (over.length) {
          const partsOf = createParts(this, files, !!minify, root);
          const shown = new Set<string>();
          const causes: string[] = [];
          for (const screen of over) {
            const parts = await partsOf(screen);
            // The heaviest screen, and one that is heavy for another reason.
            const isKnown = parts.every(
              ({ name, bytes }) => shown.has(name) || bytes < screen.bytes / 10
            );
            if (isKnown && shown.size) continue;
            parts.forEach(({ name }) => shown.add(name));
            causes.push(
              '',
              `The largest parts of ${screen.name}, each compressed alone:`,
              ...table(
                parts.map(({ name, bytes, way }) => [kB(bytes), name, way])
              )
            );
            if (causes.filter(line => !line).length === CAUSES) break;
          }
          stop(
            this,
            [
              `${over.length} of ${screens.length} ${screens.length === 1 ? 'screen' : 'screens'} over the limit. To open a screen the browser loads this much JavaScript and CSS (Brotli):`,
              ...table(
                over.map(({ name, bytes, limit }) => [
                  kB(bytes),
                  `limit ${kB(limit)}`,
                  name,
                ])
              ),
              ...causes,
              '',
              'Fix: load what a screen does not need at once with import(), or use a smaller package.',
              `If it needs it all, raise \`max\`, or give one screen a limit of its own: screens: { '${over[0].address}': '${Math.ceil(over[0].bytes / 1000)} kB' }.`,
            ].join('\n')
          );
        }

        if (screens.some(({ limit }) => limit < Infinity)) {
          const [closest] = [...screens].sort(
            (a, b) => b.bytes / b.limit - a.bytes / a.limit
          );
          report = `Every screen is within its limit. The closest is ${closest.name}: ${kB(closest.bytes)} of ${kB(closest.limit)}.`;
          return;
        }
        const shared = [...screens[0].files].filter(file =>
          screens.every(({ files }) => files.has(file))
        );
        report = [
          'To open a screen the browser loads this much JavaScript and CSS (Brotli):',
          ...table(screens.map(({ name, bytes }) => [kB(bytes), name])),
          ...(screens.length > 1
            ? [
                `${kB(await files.sizeOfAll(shared))} of it is the same for every screen.`,
              ]
            : []),
          'Give screenSize() a `max` to stop a build that goes over it.',
        ].join('\n');
      },
    },
    closeBundle() {
      if (report) config.logger.info(`\n[${NAME}] ${report}`);
    },
  };
};
