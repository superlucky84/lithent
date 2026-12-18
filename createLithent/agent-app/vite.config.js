import { resolve } from 'path';
import { defineConfig } from 'vite';
import checker from 'vite-plugin-checker';
import tailwindcss from '@tailwindcss/vite';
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
    lithentRouter({ serverLoaders: true }),
    lithentVitePlugin(),
    tailwindcss(),
  ],
  resolve: {
    alias: {
      '@': resolve(import.meta.dirname, './src'),
    },
  },
  build: {
    target: ['es2020', 'edge88', 'firefox78', 'chrome87', 'safari14'],
    outDir: 'dist/client',
    manifest: true,
    rolldownOptions: {
      input: resolve(import.meta.dirname, 'src/entry.client.tsx'),
    },
  },
});
