import { defineConfig } from '@playwright/test';
const baseURL = 'http://127.0.0.1:24286';
export default defineConfig({
  testMatch: 'cart.spec.mjs',
  use: {
    baseURL,
    browserName: process.env.LITHENT_E2E_BROWSER ?? 'chromium',
    launchOptions: { executablePath: process.env.LITHENT_CHROME },
  },
  webServer: {
    command:
      '../../../../node_modules/.bin/vite --host 127.0.0.1 --port 24286 --strictPort',
    url: baseURL,
  },
});
