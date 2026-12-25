import { defineConfig, devices } from '@playwright/test';
import { origin, ports } from './e2e/ports.mjs';

const browsers = {
  chromium: { name: 'chromium', device: 'Desktop Chrome' },
  firefox: { name: 'firefox', device: 'Desktop Firefox' },
  webkit: { name: 'webkit', device: 'Desktop Safari' },
} as const;
const selected = process.env.LITHENT_E2E_BROWSER ?? 'chromium';
if (!Object.hasOwn(browsers, selected))
  throw new Error(
    `Invalid LITHENT_E2E_BROWSER: ${JSON.stringify(selected)}; expected chromium, firefox or webkit`
  );
const browser = browsers[selected as keyof typeof browsers];
const cores = ['base', 'concurrent'] as const;

export default defineConfig({
  metadata: { browser: browser.name },
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  timeout: 30_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: !!process.env.CI,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    ...devices[browser.device],
    browserName: browser.name,
    launchOptions:
      browser.name === 'firefox'
        ? { firefoxUserPrefs: { 'browser.chrome.site_icons': false } }
        : browser.name === 'chromium' && process.env.LITHENT_CHROME
          ? { executablePath: process.env.LITHENT_CHROME }
          : {},
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: cores.map(core => ({
    name: core,
    // The widget bundles (the template and the framework comparison) have
    // their framework built in, so they have nothing to check on the
    // concurrent server. The measurement and the page of the demo do not use
    // that server.
    testIgnore:
      core === 'base'
        ? '**/scheduler.spec.ts'
        : [
            '**/widget-template.spec.ts',
            '**/widget-compare.spec.ts',
            '**/ax-demo-measure.spec.ts',
            '**/ax-demo-page.spec.ts',
            // The template builds have the base core built in; the concurrent
            // core is checked by `pnpm check:scaffold:concurrent`.
            '**/templates.spec.ts',
          ],
    use: { baseURL: origin(ports.fixtures[core]) },
  })),
  webServer: [
    ...cores.map(core => ({
      command: `node e2e/server.mjs ${core}`,
      url: `${origin(ports.fixtures[core])}/e2e/fixtures/integration.html`,
      reuseExistingServer: false,
      timeout: 60_000,
      gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 5000 },
    })),
    // The create-lithent templates as built by `pnpm build`: the express
    // server in production, and the basic SPA through `vite preview`.
    {
      command: 'node server.js',
      cwd: 'createLithent/express',
      env: { NODE_ENV: 'production', PORT: String(ports.express) },
      url: `${origin(ports.express)}/`,
      reuseExistingServer: false,
      timeout: 60_000,
      gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 5000 },
    },
    {
      command: `node_modules/.bin/vite preview --host 127.0.0.1 --port ${ports.basic} --strictPort`,
      cwd: 'createLithent/basic',
      url: `${origin(ports.basic)}/`,
      reuseExistingServer: false,
      timeout: 60_000,
      gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 5000 },
    },
    {
      command: 'node server.js',
      cwd: 'createLithent/agent-app',
      env: { NODE_ENV: 'production', PORT: String(ports.agentApp) },
      url: `${origin(ports.agentApp)}/`,
      reuseExistingServer: false,
      timeout: 60_000,
      gracefulShutdown: { signal: 'SIGTERM' as const, timeout: 5000 },
    },
  ],
});
