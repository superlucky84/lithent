import { resolve } from 'node:path';
import { axtapeVitePlugin } from '@axtape/core/vite';
import lithentVitePlugin from '@lithent/lithent-vite';
import { defineConfig } from 'vite';
import { shopApi } from './server/api.ts';

export default defineConfig({
  plugins: [lithentVitePlugin(), axtapeVitePlugin(), shopApi()],
  resolve: {
    alias: { '@': resolve(import.meta.dirname, 'src') },
  },
});
