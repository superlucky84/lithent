import { resolve } from 'path';
import { defineConfig } from 'vite';
import checker from 'vite-plugin-checker';
import tailwindcss from '@tailwindcss/vite';
import lithentVitePlugin from '@lithent/lithent-vite';
// Framework mode (see src/router.ts):
// import lithentRouter from '@lithent/router/vite';

export default defineConfig({
  plugins: [
    // lithentRouter(),
    lithentVitePlugin(),
    tailwindcss(),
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
    // Preserve the browser target used before the Vite 8 migration.
    target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'],
    emptyOutDir: false,
    sourcemap: true,
  },
  server: {
    open: '/',
  },
});
