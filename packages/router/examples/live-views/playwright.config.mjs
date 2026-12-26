import { defineConfig } from '@playwright/test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const baseURL = 'http://127.0.0.1:24282';
export default defineConfig({
  testMatch: 'views.spec.mjs',
  use: {
    baseURL,
    launchOptions: { executablePath: process.env.LITHENT_CHROME },
  },
  webServer: {
    command: 'node seed.mjs && node server.mjs',
    url: baseURL + '/views/orders',
    env: {
      PORT: '24282',
      VIEWS_DB: join(mkdtempSync(join(tmpdir(), 'view-e2e-')), 'test.sqlite'),
    },
  },
});
