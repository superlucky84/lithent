import lithentRouter from '@lithent/router/vite';
import { resolve } from 'node:path';
export default {
  plugins: [lithentRouter({ appDirectory: 'app', serverLoaders: true })],
  oxc: { jsx: { runtime: 'automatic', importSource: 'lithent' } },
  build: {
    rolldownOptions: {
      input: resolve(import.meta.dirname, 'app/entry.client.tsx'),
    },
  },
};
