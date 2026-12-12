import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { h } from 'lithent';
import type { TagFunction } from 'lithent';
import { renderToString } from 'lithent/ssr';
import { explodeOptionalSegments } from './match';
import { discardBody } from './response';
import type { RouteObject } from './router';
import type { RouteConfigEntry } from './routes';
import {
  StaticRouterProvider,
  createStaticHandler,
  serializeHydrationData,
} from './server';
import type { StaticHandlerContext } from './server';

/** Shorthand prerender option in `lithentRouter({ prerender })` (DC-39, #163). */
export type PrerenderConfig =
  | boolean
  | string[]
  | (() => string[] | Promise<string[]>);

export type PrerenderRenderArgs = {
  path: string;
  context: StaticHandlerContext;
  bodyHtml: string;
  hydrationScript: string;
  template?: string;
};

/** Full prerender option object for `lithentRouter({ prerender })` (DC-39, #163). */
export type PrerenderOptions = {
  /** `true` auto-collects static paths, or provide an explicit list / async generator. */
  paths: PrerenderConfig;
  /** Origin used for synthetic `Request` objects (default `'http://localhost'`). */
  origin?: string;
  /** Router basename (default `'/'`). */
  basename?: string;
  /** Emit `<path>/index.data.json` alongside `<path>/index.html` (default `true`). */
  emitData?: boolean;
  /** Custom HTML document assembly hook. */
  render?: (args: PrerenderRenderArgs) => string | Promise<string>;
};

export type PrerenderRuntime = {
  h: typeof h;
  renderToString: typeof renderToString;
  createStaticHandler: typeof createStaticHandler;
  StaticRouterProvider: typeof StaticRouterProvider;
  serializeHydrationData: typeof serializeHydrationData;
};

export type PrerenderRoutesOptions = {
  routes: RouteObject[];
  outDir: string;
  paths: string[];
  origin?: string;
  basename?: string;
  emitData?: boolean;
  template?: string;
  render?: (args: PrerenderRenderArgs) => string | Promise<string>;
  /** Optional SSR-loaded runtime modules to avoid dual module graphs under Vite SSR. */
  runtime?: PrerenderRuntime;
};

export type PrerenderResult = {
  /** Written HTML file paths relative to `outDir`. */
  files: string[];
  /** Prerendered URL paths. */
  paths: string[];
};

const isDynamicSegment = (segment: string) =>
  segment.startsWith(':') || segment === '*';

const normalizeStaticPath = (raw: string): string => {
  if (raw.includes('\0') || raw.includes('\\') || /[?#]/.test(raw)) {
    throw new Error(`Invalid prerender path "${raw}"`);
  }
  const segs = raw.split('/').filter(Boolean);
  for (const seg of segs) {
    if (seg === '.' || seg === '..') {
      throw new Error(`Invalid prerender path "${raw}"`);
    }
  }
  return segs.length ? '/' + segs.join('/') : '/';
};

const resolveOutFile = (outRoot: string, rel: string): string => {
  const target = resolve(outRoot, rel);
  const relToRoot = relative(outRoot, target);
  if (
    relToRoot === '' ||
    relToRoot === '..' ||
    relToRoot.startsWith('../') ||
    relToRoot.startsWith('..\\') ||
    isAbsolute(relToRoot)
  ) {
    throw new Error(`Prerender output path escapes outDir: "${rel}"`);
  }
  return target;
};

/**
 * Collects all static (non-dynamic, non-splat) leaf and index paths from a
 * `routes.ts` / `flatRoutes()` route config tree (DC-39, #163).
 */
export const collectStaticPaths = (
  entries: RouteConfigEntry[],
  parentPath = ''
): string[] => {
  const found = new Set<string>();

  const walk = (list: RouteConfigEntry[], prefix: string) => {
    for (const entry of list) {
      const rawPath = entry.path || '';
      const variants = rawPath.includes('?')
        ? explodeOptionalSegments(rawPath)
        : [rawPath];

      for (const variant of variants) {
        const segs = variant.split('/').filter(Boolean);
        if (segs.some(isDynamicSegment)) continue;

        const joined = segs.length
          ? normalizeStaticPath([prefix, ...segs].join('/'))
          : prefix || '/';

        if (entry.index) {
          found.add(joined);
          continue;
        }

        if (entry.children && entry.children.length) {
          walk(entry.children, joined === '/' ? '' : joined);
        } else if (entry.path !== undefined) {
          found.add(joined);
        }
      }
    }
  };

  walk(entries, parentPath);
  return [...found];
};

const injectIntoTemplate = (
  template: string,
  bodyHtml: string,
  hydrationScript: string
): string => {
  let out = template;
  if (out.includes('<!--app-html-->')) {
    out = out.replace('<!--app-html-->', () => bodyHtml);
  } else if (/<div\s+id=["'](?:root|app)["'][^>]*><\/div>/i.test(out)) {
    out = out.replace(
      /(<div\s+id=["'](?:root|app)["'][^>]*>)(<\/div>)/i,
      (_m, open: string, close: string) => `${open}${bodyHtml}${close}`
    );
  } else if (/<\/body>/i.test(out)) {
    out = out.replace(/<\/body>/i, () => `${bodyHtml}</body>`);
  } else {
    out += bodyHtml;
  }

  if (/<\/body>/i.test(out)) {
    return out.replace(/<\/body>/i, () => `${hydrationScript}</body>`);
  }
  return out + hydrationScript;
};

const assembleHtml = (
  bodyHtml: string,
  hydrationScript: string,
  template?: string
): string => {
  const trimmed = bodyHtml.trimStart();
  if (/^<!doctype\s+html/i.test(trimmed) || /^<html[\s>]/i.test(trimmed)) {
    const withDoctype = /^<!doctype/i.test(trimmed)
      ? bodyHtml
      : `<!doctype html>${bodyHtml}`;
    return /<\/body>/i.test(withDoctype)
      ? withDoctype.replace(/<\/body>/i, () => `${hydrationScript}</body>`)
      : withDoctype + hydrationScript;
  }
  if (template) {
    return injectIntoTemplate(template, bodyHtml, hydrationScript);
  }
  return `<!doctype html><html><head><meta charset="utf-8"></head><body>${bodyHtml}${hydrationScript}</body></html>`;
};

const outputFilesForPath = (
  urlPath: string
): { htmlRel: string; dataRel: string } => {
  const clean = normalizeStaticPath(urlPath);
  if (clean === '/') {
    return { htmlRel: 'index.html', dataRel: 'index.data.json' };
  }
  const sub = clean.slice(1);
  return {
    htmlRel: `${sub}/index.html`,
    dataRel: `${sub}/index.data.json`,
  };
};

/**
 * Prerenders the given route paths to static `<path>/index.html` (with
 * serialized hydration data) and optional `<path>/index.data.json` files
 * using `createStaticHandler` + `renderToString` (DC-39, #163).
 */
export const prerenderRoutes = async ({
  routes,
  outDir,
  paths,
  origin = 'http://localhost',
  basename = '/',
  emitData = true,
  template,
  render,
  runtime,
}: PrerenderRoutesOptions): Promise<PrerenderResult> => {
  const rt = runtime || {
    h,
    renderToString,
    createStaticHandler,
    StaticRouterProvider,
    serializeHydrationData,
  };
  const base = normalizeStaticPath(basename);
  const outRoot = resolve(outDir);
  const handler = rt.createStaticHandler(routes, { basename: base });
  const files: string[] = [];
  const renderedPaths: string[] = [];
  const uniquePaths = [...new Set(paths.map(normalizeStaticPath))];

  for (const urlPath of uniquePaths) {
    const reqPath =
      base === '/' ? urlPath : urlPath === '/' ? base : `${base}${urlPath}`;
    const reqUrl = new URL(reqPath, origin).href;
    const result = await handler.query(new Request(reqUrl));
    if (result instanceof Response) {
      discardBody(result);
      continue;
    }

    const bodyHtml = rt.renderToString(
      rt.h(rt.StaticRouterProvider as unknown as TagFunction, {
        context: result,
      })
    );
    const serialized = rt.serializeHydrationData(result);
    const hydrationScript = `<script>window.__lithentRouterState=${serialized};</script>`;
    const hasInlineState =
      /<script\b[^>]*>\s*window\.__lithentRouterState\s*=/.test(bodyHtml) ||
      bodyHtml.includes(`=${serialized};</script>`);

    const html = render
      ? await render({
          path: urlPath,
          context: result,
          bodyHtml,
          hydrationScript,
          template,
        })
      : assembleHtml(bodyHtml, hasInlineState ? '' : hydrationScript, template);

    const { htmlRel, dataRel } = outputFilesForPath(urlPath);
    const htmlAbs = resolveOutFile(outRoot, htmlRel);
    mkdirSync(dirname(htmlAbs), { recursive: true });
    writeFileSync(htmlAbs, html, 'utf8');
    files.push(htmlRel);
    renderedPaths.push(urlPath);

    if (emitData) {
      const dataAbs = resolveOutFile(outRoot, dataRel);
      mkdirSync(dirname(dataAbs), { recursive: true });
      writeFileSync(
        dataAbs,
        JSON.stringify(
          {
            loaderData: result.loaderData,
            ...(result.actionData ? { actionData: result.actionData } : null),
            errors: JSON.parse(serialized).errors ?? null,
          },
          null,
          2
        ),
        'utf8'
      );
    }
  }

  return { files, paths: renderedPaths };
};
