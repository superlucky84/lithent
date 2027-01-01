import { resolve } from 'node:path';
import { defineConfig } from 'vite';
import checker from 'vite-plugin-checker';
import lithentVitePlugin from '@lithent/lithent-vite';

export default defineConfig({
  plugins: [
    // Both Light DOM host and Shadow DOM custom-element widgets share
    // 3-Layer CSS (tokens.css -> ui/ -> *.scoped.css).
    lithentVitePlugin({ scopedCss: { shadow: true } }),
    !process.env.VITEST &&
      checker({
        typescript: true,
        eslint: {
          useFlatConfig: true,
          lintCommand: 'eslint "src/**/*.{ts,tsx}"',
        },
      }),
  ],
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'],
    sourcemap: true,
  },
  server: {
    open: '/',
  },
});
