import { defineConfig } from 'vite';

export default defineConfig({
  build: {
    emptyOutDir: false,
    lib: {
      entry: 'src/scoped.ts',
      formats: ['es', 'cjs'],
      fileName: format => 'scoped.' + (format === 'es' ? 'mjs' : 'cjs'),
    },
  },
});
