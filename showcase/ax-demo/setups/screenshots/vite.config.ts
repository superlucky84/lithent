import { resolve } from 'node:path';
import lithentVitePlugin from '@lithent/lithent-vite';
import { defineConfig } from 'vite';
import { shopApi } from './server/api.ts';

export default defineConfig({
  plugins: [lithentVitePlugin(), shopApi()],
  resolve: {
    alias: { '@': resolve(import.meta.dirname, 'src') },
  },
});
