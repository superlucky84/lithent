import { resolve } from 'path';
import { defineConfig } from 'vite';
import checker from 'vite-plugin-checker';
import tailwindcss from '@tailwindcss/vite';
import lithentMdx from '@lithent/lithent-mdx';
import lithentVitePlugin from '@lithent/lithent-vite';
import lithentRouter from '@lithent/router/vite';

export default defineConfig({
  plugins: [
    !process.env.VITEST &&
      checker({
        typescript: true,
        eslint: {
          useFlatConfig: true,
          lintCommand: 'eslint "./src/**/*.{ts,tsx}"',
        },
      }),
    // Routes from src/routes.ts, one chunk per route, and the manifest the
    // server reads to link each page's scripts and styles.
    lithentRouter(),
    lithentMdx(),
    lithentVitePlugin(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    // Preserve the browser target used before the Vite 8 migration.
    target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'],
    // The browser build; `npm run build` also builds src/entry.server.tsx
    // into dist/server. The server finds the browser entry in the manifest.
    outDir: 'dist/client',
    manifest: true,
    rolldownOptions: {
      input: resolve(import.meta.dirname, 'src/entry.client.tsx'),
    },
  },
});
