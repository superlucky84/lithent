// What the browser loads to open each screen of an app, and a limit for it
// (docs/ax-dx DC-6, DC-9, DC-10, #188). Works on the files that the build is
// about to write, for apps with `routes.ts` and with route objects.

import { existsSync, readFileSync } from 'node:fs';
import { SourceMap } from 'node:module';
import type { SourceMapPayload } from 'node:module';
import { dirname, join, relative } from 'node:path';
import { promisify } from 'node:util';
import { brotliCompress } from 'node:zlib';
import { isCSSRequest, minify, normalizePath } from 'vite';
import type { Plugin, ResolvedConfig, Rolldown } from 'vite';
import { explodeOptionalSegments, matchRoutes } from './match';
import { readApp } from './read-app';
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
/**
 * A chunk before Vite writes the HTML. Vite then takes away an entry of only
 * imports, as the HTML names these itself, and a chunk of only styles.
 */
type FirstChunk = Pick<
  Chunk,
  'fileName' | 'isEntry' | 'facadeModuleId' | 'imports'
> & {
  css: string[];
  /** The stylesheets of the app that are in `css`. */
  styles: string[];
};

type Screen = {
  address: string;
  /** The address, and the router when the app has several. */
  name: string;
  limit: number;
  bytes: number;
  /** The files that the browser loads, also those of no build: externals. */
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

/** A stylesheet that the page loads by itself, not as text or by its URL. */
const isStyle = (id: string) =>
  isCSSRequest(id) && !/[?&](?:url|inline|raw|transform-only)\b/.test(id);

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
    patterns.add(route.pattern);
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

/** With `build.cssCodeSplit: false` every page has the one stylesheet. */
const oneStylesheet = (bundle: Bundle, chunks: Chunk[]) => {
  if (!chunks.some(({ moduleIds }) => moduleIds.some(isStyle))) return [];
  const assets = Object.values(bundle).filter(
    (output): output is Rolldown.OutputAsset => output.type === 'asset'
  );
  // Another one of this name is a file that the app loads by its URL. With the
  // same text the two are one file.
  const own = assets.filter(({ originalFileNames }) =>
    originalFileNames.includes('style.css')
  );
  return (
    own.length ? own : assets.filter(({ names }) => names.includes('style.css'))
  ).map(({ fileName }) => fileName);
};

/** The files of a build, by what the browser loads together. */
const filesOf = (
  bundle: Bundle,
  firstChunks: FirstChunk[],
  cssCodeSplit: boolean
) => {
  const chunks = Object.values(bundle).filter(
    (output): output is Chunk => output.type === 'chunk'
  );
  const removed = new Map(
    firstChunks
      .filter(({ fileName }) => !bundle[fileName])
      .map(chunk => [chunk.fileName, chunk])
  );
  const everywhere = cssCodeSplit ? [] : oneStylesheet(bundle, chunks);

  /** Adds a chunk with all that it loads with it: its static imports and CSS. */
  const collect = (fileName: string, files: Set<string>) => {
    const queue = new Set([fileName]);
    for (const name of queue) {
      if (files.has(name)) continue;
      const chunk = bundle[name] as Chunk | undefined;
      const gone = removed.get(name);
      if (!gone) files.add(name);
      // Another plugin may have put a stylesheet into the JavaScript.
      for (const css of chunk?.viteMetadata?.importedCss || gone?.css || []) {
        if (bundle[css]) files.add(css);
      }
      for (const next of (chunk || gone)?.imports || []) queue.add(next);
    }
    return files;
  };

  /**
   * What the browser has loaded when a chunk runs: one answer for each entry
   * that leads there, also through `import()`.
   */
  const waysTo = (fileName: string) =>
    [...chunks, ...removed.values()]
      .filter(({ isEntry }) => isEntry)
      .flatMap(entry => {
        const seen = new Set<string>();
        const queue = [collect(entry.fileName, new Set(everywhere))];
        for (const files of queue) {
          if (files.has(fileName)) {
            return { files, start: entry.facadeModuleId };
          }
          for (const name of files) {
            for (const next of (bundle[name] as Chunk)?.dynamicImports || []) {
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
      size = !output
        ? Promise.resolve(0)
        : brotli(output.type === 'chunk' ? output.code : output.source);
      sizes.set(fileName, size);
    }
    return size;
  };
  const sizeOfAll = async (files: Iterable<string>) =>
    (await Promise.all([...files].map(sizeOf))).reduce((sum, n) => sum + n, 0);

  /** What screens load that this build does not have. */
  const outside = (screens: Screen[]) =>
    [...new Set(screens.flatMap(({ files }) => [...files]))].filter(
      name => !bundle[name]
    );

  return { chunks, collect, waysTo, sizeOf, sizeOfAll, outside };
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

/** How much the error names: parts of a screen, screens with parts, screens. */
const PARTS = 5;
const CAUSES = 3;
const LISTED = 10;

/** The code of one name in a screen: its size alone, and the way to it. */
type Part = { name: string; bytes: number; way: string };

/**
 * The code of a chunk by the names of its modules, as the build writes it.
 * Minifying drops code that nothing uses and moves code into its only caller:
 * the source map tells what is left, and where it comes from.
 */
const splitCode = async (
  { modules }: Chunk,
  /** The whole chunk before it is minified. */
  code: string,
  isMinified: boolean,
  nameOf: (id: string) => string
) => {
  const parts = new Map<string, string>();
  const add = (name: string | undefined, text: string) =>
    name && parts.set(name, (parts.get(name) || '') + text);

  /** The name of every line of the chunk. */
  const names: string[] = [];
  let end = 0;
  let line = 0;
  for (const [id, { code: text }] of Object.entries(modules)) {
    const start = text ? code.indexOf(text, end) : -1;
    if (start < 0) continue;
    if (!isMinified) add(nameOf(id), text!);
    line += code.slice(end, start).split('\n').length - 1;
    end = start + text!.length;
    for (const last = line + text!.split('\n').length; line < last; line++) {
      names[line] = nameOf(id);
    }
    line--;
  }
  if (!isMinified) return parts;

  const small = await minify('chunk.js', code, {
    module: true,
    mangle: { toplevel: true },
    sourcemap: true,
  });
  const map = new SourceMap(small.map as unknown as SourceMapPayload);
  small.code.split('\n').forEach((text, row) => {
    for (let column = 0; column < text.length; column++) {
      const entry = map.findEntry(row, column);
      if ('originalLine' in entry) add(names[entry.originalLine], text[column]);
    }
  });
  return parts;
};

/** Finds what makes a screen heavy: its largest packages, files and styles. */
const createParts = (
  context: Context,
  { chunks, sizeOf }: Files,
  firstChunks: FirstChunk[],
  /** The chunks before they are minified, by their first names. */
  rendered: Map<string, string>,
  isMinified: boolean,
  root: string
) => {
  const nameOf = createNames(root);
  const sizes = new Map<string, Promise<Map<string, number>>>();
  /** What a chunk has of each name, compressed alone. */
  const sizesIn = (chunk: Chunk) => {
    let found = sizes.get(chunk.fileName);
    if (!found) {
      const code = rendered.get(chunk.preliminaryFileName) || '';
      found = splitCode(chunk, code, isMinified, nameOf).then(
        async parts =>
          new Map(
            await Promise.all(
              [...parts].map(
                async ([name, text]) => [name, await brotli(text)] as const
              )
            )
          )
      );
      sizes.set(chunk.fileName, found);
    }
    return found;
  };

  /** The shortest way to every name by static imports, as names. */
  const waysFrom = (roots: string[]) => {
    const modules = new Map(roots.map(id => [id, [nameOf(id)]]));
    const ways = new Map<string, string[]>();
    for (const [id, way] of modules) {
      const name = way.at(-1)!;
      if (!ways.has(name)) ways.set(name, way);
      for (const next of context.getModuleInfo(id)?.importedIds || []) {
        if (modules.has(next)) continue;
        const to = nameOf(next);
        modules.set(next, to === name ? way : [...way, to]);
      }
    }
    return ways;
  };

  return async ({ files, roots }: Screen): Promise<Part[]> => {
    const loaded = chunks.filter(({ fileName }) => files.has(fileName));
    const ways = waysFrom(roots);

    const scripts = new Map<string, number>();
    for (const parts of await Promise.all(loaded.map(sizesIn))) {
      for (const [name, bytes] of parts) {
        scripts.set(name, (scripts.get(name) || 0) + bytes);
      }
    }
    const parts = [...scripts].map(([name, bytes]) => {
      const way = ways.get(name) || [];
      return { name, bytes, way: way.length > 1 ? way.join(' → ') : '' };
    });

    const styles = [...files]
      .filter(name => !chunks.some(({ fileName }) => fileName === name))
      .map(async name => {
        const from = firstChunks
          .filter(({ css }) => css.includes(name))
          .flatMap(({ styles }) => styles);
        const way = [...new Set(from.map(nameOf))].join(', ');
        return { name, bytes: await sizeOf(name), way: way && `from ${way}` };
      });
    return [...parts, ...(await Promise.all(styles))]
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
}: ScreenSizeOptions = {}): Plugin[] => {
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
  /** The chunks before they are minified, by their first names. */
  const rendered = new Map<string, string>();
  let firstChunks: FirstChunk[] = [];

  const measure = async (context: Context, files: Files) => {
    const { source, routers } = await readApp(config).catch(error =>
      stop(context, `Cannot measure the screens. ${error.message}`)
    );
    const { real, gaps } = source;
    const key = (id: string) => real(cleanId(id));

    /** The modules of the build, and the chunk of each one. */
    const ids = new Map<string, string>();
    for (const id of context.getModuleIds()) {
      if (!ids.has(key(id)) || cleanId(id) === id) ids.set(key(id), id);
    }
    const chunkOf = new Map<string, string>();
    for (const { fileName, moduleIds } of files.chunks) {
      for (const id of moduleIds) chunkOf.set(id, fileName);
    }

    const pageIds = async (route: Route) => {
      const found = route.parts.map(({ file }) => ids.get(file));
      if (route.fromPackage) {
        const { specifier, importer } = route.fromPackage;
        const page = await context.resolve(specifier, importer);
        found.push(page && !page.external ? page.id : undefined);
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

  const build: Pick<Plugin, 'apply' | 'applyToEnvironment'> = {
    apply: 'build',
    applyToEnvironment: ({ config: { consumer } }) => consumer === 'client',
  };
  const start: Plugin = {
    name: `${NAME}:start`,
    ...build,
    generateBundle: {
      order: 'pre',
      handler(_, bundle) {
        firstChunks = Object.values(bundle).flatMap(output => {
          if (output.type !== 'chunk') return [];
          const { fileName, isEntry, facadeModuleId, imports } = output;
          const { viteMetadata, moduleIds } = output as Chunk;
          return {
            fileName,
            isEntry,
            facadeModuleId,
            imports,
            css: [...(viteMetadata?.importedCss || [])],
            styles: moduleIds.filter(isStyle),
          };
        });
      },
    },
  };
  const check: Plugin = {
    name: NAME,
    ...build,
    configResolved(resolved) {
      config = resolved;
    },
    buildStart() {
      report = '';
      skipped = 0;
      rendered.clear();
    },
    renderChunk: {
      // Before a plugin changes the code of the modules.
      order: 'pre',
      handler(code, { fileName }) {
        if (limits.size || max !== undefined) rendered.set(fileName, code);
        return null;
      },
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

        const files = filesOf(bundle, firstChunks, cssCodeSplit);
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

        const outside = files.outside(screens);
        const uncounted = outside.length
          ? [
              `Not counted, as this build does not have it: ${outside.join(', ')}.`,
            ]
          : [];

        const over = screens.filter(({ bytes, limit }) => bytes > limit);
        if (over.length) {
          const partsOf = createParts(
            this,
            files,
            firstChunks,
            rendered,
            !!minify,
            root
          );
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
                over
                  .slice(0, LISTED)
                  .map(({ name, bytes, limit }) => [
                    kB(bytes),
                    `limit ${kB(limit)}`,
                    name,
                  ])
              ),
              ...(over.length > LISTED
                ? [`  and ${over.length - LISTED} more`]
                : []),
              ...uncounted,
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
          report = [
            `Every screen is within its limit. The closest is ${closest.name}: ${kB(closest.bytes)} of ${kB(closest.limit)}.`,
            ...uncounted,
          ].join('\n');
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
          ...uncounted,
          'Give screenSize() a `max` to stop a build that goes over it.',
        ].join('\n');
      },
    },
    closeBundle() {
      if (report) config.logger.info(`\n[${NAME}] ${report}`);
    },
  };
  return [start, check];
};
