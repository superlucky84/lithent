import { defineConfig } from '@playwright/test';
const baseURL = 'http://127.0.0.1:24282';
export default defineConfig({
  testMatch: 'views.spec.mjs',
  use: {
    baseURL,
    browserName: process.env.LITHENT_E2E_BROWSER ?? 'chromium',
    launchOptions: { executablePath: process.env.LITHENT_CHROME },
  },
  webServer: {
    command: 'node test-server.mjs',
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
    url: baseURL + '/views/orders',
    env: {
      PORT: '24282',
    },
  },
});
