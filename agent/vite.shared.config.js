import { defineConfig } from 'vite';
export default defineConfig({
  build: {
    emptyOutDir: false,
    lib: {
      entry: 'src/shared.ts',
      formats: ['es', 'cjs'],
      fileName: format => 'shared.' + (format === 'es' ? 'mjs' : 'cjs'),
    },
    rolldownOptions: {
      external: ['lithent', 'lithent/agent'],
    },
  },
});
