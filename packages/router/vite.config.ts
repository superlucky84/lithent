import { resolve } from 'path';
import { defineConfig } from 'vite';
import dts from 'vite-plugin-dts';
import { emitDeclarationFormats } from '../../scripts/emit-declaration-formats.mjs';

/**
 * `LITHENT_CORE=concurrent` points the bare `lithent` specifier at the built
 * concurrent bundle, the way a consumer aliases it, so the same suite runs on
 * both cores. Requires `pnpm build:concurrent` first. The match is anchored:
 * subpaths (`lithent/ssr`, `lithent/helper`, …) keep the real package.
 */
const coreAlias =
  process.env.LITHENT_CORE === 'concurrent'
    ? [
        {
          find: /^lithent$/,
          replacement: resolve(
            import.meta.dirname,
            '../../lithentConcurrent/dist/lithentConcurrent.mjs'
          ),
        },
      ]
    : [];

export default defineConfig({
  oxc: {
    jsx: {
      runtime: 'classic',
      development: false,
      pragma: 'h',
      pragmaFrag: 'Fragment',
    },
  },
  plugins: [
    dts({
      outDir: ['dist'],
      exclude: ['src/tests/**'],
      // `vite` is ESM-only and imported for types (src/vite.ts): the
      // CommonJS declarations read it with `resolution-mode: import`.
      afterBuild: () =>
        emitDeclarationFormats(resolve(import.meta.dirname, 'dist'), {
          esmTypeImports: ['vite'],
        }),
    }),
  ],
  resolve: {
    alias: coreAlias,
  },
  build: {
    target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'],
    emptyOutDir: false,
    sourcemap: true,
    lib: {
      formats: ['es', 'cjs'],
      entry: {
        lithentRouter: resolve(import.meta.dirname, 'src/index.ts'),
        fp: resolve(import.meta.dirname, 'src/fp.ts'),
        // `@lithent/router/server`: createStaticHandler, StaticRouterProvider,
        // serializeHydrationData (docs/router DESIGN §9.1).
        server: resolve(import.meta.dirname, 'src/server.tsx'),
        devtools: resolve(import.meta.dirname, 'src/devtools.tsx'),
        // `@lithent/router/agent`: AgentBridge & WebMCP adapter (docs/agent-router).
        agent: resolve(import.meta.dirname, 'src/agent.tsx'),
        // `@lithent/router/axtape`: dev-only Lithent × @axtape/core adapter (docs/ax-runtime).
        axtape: resolve(import.meta.dirname, 'src/axtape.tsx'),
        // `@lithent/router/recorder`: production event recording (docs/ax-recorder).
        recorder: resolve(import.meta.dirname, 'src/recorder.ts'),
        // `@lithent/router/routes` and `@lithent/router/vite`: the routes.ts
        // helpers and the Vite plugin (DESIGN §10).
        routes: resolve(import.meta.dirname, 'src/routes.ts'),
        vite: resolve(import.meta.dirname, 'src/vite.ts'),
        // `@lithent/router/fs-routes`: flatRoutes() (DESIGN §11).
        'fs-routes': resolve(import.meta.dirname, 'src/fs-routes.ts'),
        // `@lithent/router/node`: Node request and response (DC-16).
        node: resolve(import.meta.dirname, 'src/node.ts'),
      },
      fileName: (format, entryName) =>
        `${entryName}.${format === 'cjs' ? 'cjs' : 'mjs'}`,
    },
    rolldownOptions: {
      external: ['fp-pack', /^lithent(\/.*)?$/, /^vite$/, /^node:/],
      // `@lithent/router/vite` has a default export (the plugin) and named
      // constants; CommonJS callers read `.default`.
      output: {
        exports: 'named',
        // The router and all it uses stay in one shared chunk. Otherwise the
        // recorder, which uses a part of it, makes two that every entry point
        // imports from.
        codeSplitting: {
          groups: [{ name: 'components', test: /src\/components\.tsx$/ }],
        },
      },
    },
  },
  test: {
    environment: 'jsdom',
    include: ['src/tests/*.test.{ts,tsx}'],
  },
});
