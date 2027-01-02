import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import type { Plugin, PluginOption, ResolvedConfig } from 'vite';
import lithentTemplateVite from '@lithent/lithent-template-vite';
import type { LithentTemplateViteOptions } from '@lithent/lithent-template-vite';
import {
  transformWithHmr,
  shouldSkipTransform,
  type MarkerTransformOptions,
} from '@lithent/hmr-parser';

import { lithentAgentMcpPlugin, type LithentAgentMcpOptions } from './agentMcp';
import {
  lithentScopedCssPlugin,
  type LithentScopedCssOptions,
} from './scopedCss';

export interface LithentVitePluginOptions {
  /**
   * Files to transform. By default the app's own source files: files under
   * the project root, outside `node_modules`. Giving `include` also takes
   * files outside the root (a sibling workspace package's source, say).
   * `node_modules` is never transformed.
   */
  include?: RegExp | RegExp[];
  boundaryMarker?: string;
  createBoundaryImport?: string;
  tagFunctionImport?: string;
  devtoolsInProd?: boolean;
  jsxImportSource?: string;
  template?: boolean | LithentTemplateViteOptions;
  /**
   * Enable automatic `*.scoped.css` scoping (`DC-8`–`DC-11`, `#226`).
   * Enabled by default in Light DOM mode (0B JS style runtime in production).
   * Pass `false` to disable, or `{ shadow: true | 'only' }` for Shadow DOM
   * (`lithent/element/scoped`) lazy `adoptedStyleSheets` adoption.
   */
  scopedCss?: boolean | LithentScopedCssOptions;
  /**
   * Enable the dev-only MCP bridge exposing `lithent/agent` (and `#182`
   * `@lithent/router/axtape` causal traces) to local AI coding agents.
   * Strictly `apply: 'serve'` (0 B in production builds).
   */
  agentMcp?: boolean | LithentAgentMcpOptions;
}

/**
 * What another Vite plugin adds to a module's hot update, as its
 * `api.lithentHmr` (`@lithent/router/vite` for route modules, docs/router
 * DC-25). Asked for every transformed module; only modules with components
 * accept their own updates, and only those get it.
 */
export interface LithentHmrApi {
  module(
    id: string,
    code: string,
    ssr: boolean
  ):
    | {
        /** Exports the plugin updates itself: left out of the export check. */
        ignoredExports: string[];
        /** Code appended after the accept block, run when the module loads. */
        code: string;
      }
    | undefined;
}

export const DEFAULT_BOUNDARY_MARKER = '/* lithent:hmr-boundary */';

/**
 * Functions that only `lithent-concurrent` exports. `@lithent/router` and
 * `lithent/helper` call them when the app's core has them, so on the base
 * core the bundler reports each as an import that is always undefined.
 */
const CONCURRENT_ONLY = /`(?:deferRender|notifyStoreWrite)`/;

/** An installed package, or one of lithent's own that a workspace links. */
const isPackageFile = (id: string) => {
  const file = id.split('?')[0].replace(/\\/g, '/');
  if (file.includes('/node_modules/')) return true;
  for (let dir = dirname(file); dir !== dirname(dir); dir = dirname(dir)) {
    const path = join(dir, 'package.json');
    const { name } = existsSync(path)
      ? JSON.parse(readFileSync(path, 'utf8'))
      : {};
    if (name) return /^(?:@lithent\/|lithent(?:-|$))/.test(name);
  }
  return false;
};

const toRegExpArray = (value: RegExp | RegExp[] | undefined): RegExp[] => {
  if (!value) {
    return [/\.([cm]?[tj]sx?|mdx)$/];
  }
  return Array.isArray(value) ? value : [value];
};

const escapeRegExp = (value: string) =>
  value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

export const lithentVitePlugin = (
  options: LithentVitePluginOptions = {}
): PluginOption => {
  const templateEnabled =
    options.template === true || typeof options.template === 'object';
  const templateOptions =
    typeof options.template === 'object' ? options.template : undefined;
  const includePatterns = toRegExpArray(options.include);
  const boundaryMarker = options.boundaryMarker ?? DEFAULT_BOUNDARY_MARKER;
  const boundaryImportSpecifier =
    options.createBoundaryImport ?? 'lithent/devHelper';
  const tagFunctionImportSpecifier = options.tagFunctionImport ?? 'lithent';
  const jsxImportSource = options.jsxImportSource ?? 'lithent';

  const markerPattern =
    boundaryMarker === DEFAULT_BOUNDARY_MARKER
      ? '/\\*\\s*lithent:hmr-boundary(?:\\s+([A-Za-z0-9_,\\s]+))?\\s*\\*/'
      : `${escapeRegExp(boundaryMarker)}(?:\\s+([A-Za-z0-9_,\\s]+))?`;

  const markerRegex = new RegExp(markerPattern);
  const sharedOptimizeDeps = {
    include: ['lithent', 'lithent/jsx-runtime', 'lithent/jsx-dev-runtime'],
  };

  let config: ResolvedConfig;
  let hmrApis: LithentHmrApi[] = [];
  let devToolsEnabled: boolean | undefined = options.devtoolsInProd;

  // Library code is never an HMR boundary. The transform wraps what looks
  // like a component, and a library's build (minified names, its own
  // components) is not the app's source: wrapping it broke hydration of a
  // workspace-linked @lithent/router. Dependencies are skipped always,
  // files outside the project root unless `include` asks for them.
  const isAppFile = (id: string) => {
    const path = id.split('?')[0].replace(/\\/g, '/');
    if (path.includes('/node_modules/')) return false;
    if (options.include || !config || !config.root) return true;
    const root = config.root.replace(/\\/g, '/').replace(/\/$/, '');
    return path.startsWith(`${root}/`);
  };

  const plugin: Plugin = {
    name: 'lithent:hmr-boundary',
    config() {
      const shared = {
        optimizeDeps: {
          include: sharedOptimizeDeps.include,
        },
      };

      return {
        ...shared,
        oxc: {
          jsx: {
            runtime: 'automatic',
            importSource: jsxImportSource,
          },
        },
      };
    },
    configResolved(resolvedConfig) {
      config = resolvedConfig;
      hmrApis = (config.plugins || [])
        .map(
          p => (p.api as { lithentHmr?: LithentHmrApi } | undefined)?.lithentHmr
        )
        .filter((api): api is LithentHmrApi => !!api);
      devToolsEnabled =
        devToolsEnabled ?? (!config.isProduction || options.devtoolsInProd);
    },
    // Reports nobody can act on. A hook, not the `onwarn` option: an option set
    // here would replace the one in the app's own config.
    onLog(_level, log) {
      // Module-level directives ("use client") of packages.
      if (
        log.code === 'MODULE_LEVEL_DIRECTIVE' &&
        log.message.includes('use client')
      ) {
        return false;
      }
      // Missing source locations of directives (evanw/esbuild#3548).
      if (
        log.code === 'SOURCEMAP_ERROR' &&
        log.message.includes('resolve original location') &&
        log.pos === 0
      ) {
        return false;
      }
      // Not for the app's own files and the packages of its workspace: there the
      // same report is a mistake.
      if (
        log.code === 'IMPORT_IS_UNDEFINED' &&
        CONCURRENT_ONLY.test(log.message) &&
        isPackageFile(log.id || '')
      ) {
        return false;
      }
      return undefined;
    },
    async transform(code, id, transformOptions) {
      // Skip transform in production unless devtoolsInProd is enabled
      if (!devToolsEnabled) {
        return null;
      }

      if (
        !isAppFile(id) ||
        !includePatterns.some(pattern => pattern.test(id))
      ) {
        return null;
      }

      if (shouldSkipTransform(code)) {
        return null;
      }

      const path = id.split('?')[0];
      const extras = hmrApis
        .map(api => api.module(path, code, !!transformOptions?.ssr))
        .filter(extra => !!extra);

      let result;
      try {
        result = transformWithHmr({
          code,
          markerRegex,
          boundaryImportSpecifier,
          tagFunctionImportSpecifier,
          ignoredExports: extras.flatMap(extra => extra.ignoredExports),
        } satisfies MarkerTransformOptions);
      } catch (error) {
        this.warn(
          `[@lithent/lithent-vite] ${id} 파싱 실패: ${(error as Error).message}`
        );
        return null;
      }

      if (!result.transformed) {
        return null;
      }

      // Since we're enforce: 'post', Oxc has already transformed the code.
      // We just inject HMR code and return. Code from other plugins goes at
      // the end, so the map of every earlier line stays right; it needs the
      // accept block, which only a module with components has.
      const accepts = result.code.includes('import.meta.hot.accept(');
      return {
        code: accepts
          ? result.code + extras.map(extra => `\n${extra.code}\n`).join('')
          : result.code,
        map: result.map ?? undefined,
      };
    },
  };

  const scopedCssEnabled = options.scopedCss !== false;
  const scopedCssOptions =
    options.scopedCss !== null && typeof options.scopedCss === 'object'
      ? options.scopedCss
      : undefined;
  const scopedCssPlugins = scopedCssEnabled
    ? lithentScopedCssPlugin(scopedCssOptions)
    : [];

  const agentMcpOptions =
    options.agentMcp !== null && typeof options.agentMcp === 'object'
      ? options.agentMcp
      : undefined;
  const agentMcpEnabled =
    options.agentMcp === true || agentMcpOptions !== undefined;
  const agentMcpPlugin = agentMcpEnabled
    ? lithentAgentMcpPlugin(agentMcpOptions)
    : null;

  if (!scopedCssEnabled && !templateEnabled && !agentMcpPlugin) {
    return plugin;
  }

  const plugins: PluginOption[] = [];
  if (templateEnabled) {
    const templatePluginOption = lithentTemplateVite(templateOptions);
    if (Array.isArray(templatePluginOption)) {
      plugins.push(...templatePluginOption);
    } else {
      plugins.push(templatePluginOption);
    }
  }
  if (scopedCssPlugins.length > 0) {
    plugins.push(...scopedCssPlugins);
  }
  plugins.push(plugin);
  if (agentMcpPlugin) {
    plugins.push(agentMcpPlugin);
  }
  return plugins;
};

export default lithentVitePlugin;
