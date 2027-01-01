import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { readFileSync } from 'node:fs';
import { extname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { Page } from '@playwright/test';
import { test, expect } from './test';
import { origin, ports } from './ports.mjs';

// The create-lithent templates on @lithent/router (docs/router IMPLEMENT
// Phase 9), as `pnpm build` leaves them: the express template's production
// server and the basic SPA's preview server (playwright.config.ts).
const express = origin(ports.express);
const basic = origin(ports.basic);
const legacyBridgeDist = fileURLToPath(
  new URL('../createLithent/legacy-bridge/dist/', import.meta.url)
);

/** An expected 404 page leaves its response out of the error list. */
const allow404 = (errors: string[], path: string) => {
  for (let i = errors.length - 1; i >= 0; i--) {
    const error = errors[i];
    if (
      (error.startsWith('HTTP 404:') && error.endsWith(path)) ||
      (error.startsWith('console: Failed to load resource') &&
        error.includes('404'))
    )
      errors.splice(i, 1);
  }
};

const heading = (page: Page) => page.locator('h1').first();

test.describe('express template (SSR)', () => {
  test('server pages hydrate, and links, back and forward move between them', async ({
    page,
  }) => {
    const response = await page.goto(`${express}/`);
    expect(response?.status()).toBe(200);
    await expect(page).toHaveTitle('Recipes · Lithent App');
    // Hydrated: the counter answers.
    const counter = page.getByRole('button', { name: /Clicked 0 times/ });
    await counter.first().click();
    await expect(
      page.getByRole('button', { name: 'Clicked 1 time' }).first()
    ).toBeVisible();

    await page.click('a[href="/pasta"]');
    await expect(page).toHaveURL(`${express}/pasta`);
    await expect(heading(page)).toContainText('Pasta');
    await expect(page).toHaveTitle('Pasta · Lithent App');

    await page.click('a[href="/pasta/spaghetti-carbonara"]');
    await expect(heading(page)).toContainText('Spaghetti Carbonara');
    await page.goBack();
    await expect(heading(page)).toContainText('Pasta');
    await page.goForward();
    await expect(heading(page)).toContainText('Spaghetti Carbonara');
    expect(await page.locator('html').count()).toBe(1);
  });

  test('state kept per address starts over on the next one', async ({
    page,
  }) => {
    await page.goto(`${express}/pasta`);
    await page.fill('input[type=search]', 'carb');
    await expect(page.locator('main li')).toHaveCount(1);
    await page.click('header a[href="/"]');
    await page.click('a[href="/soups"]');
    await expect(heading(page)).toContainText('Soups');
    await expect(page.locator('input[type=search]')).toHaveValue('');
  });

  test('a slow page keeps the current one on screen with the loading bar', async ({
    page,
  }) => {
    await page.goto(`${express}/`);
    await expect(
      page.getByRole('button', { name: /Clicked 0 times/ }).first()
    ).toBeVisible();
    // Hold the category page's module: the router waits for it.
    let release!: () => void;
    const held = new Promise<void>(resolve => (release = resolve));
    await page.route(/_category-[\w-]+\.js$/, async route => {
      await held;
      await route.continue();
    });
    await page.click('a[href="/pasta"]');
    await expect(page.getByRole('progressbar')).toBeVisible();
    await expect(heading(page)).toContainText('Welcome');
    release();
    await expect(heading(page)).toContainText('Pasta');
    await expect(page.getByRole('progressbar')).toHaveCount(0);
  });

  test('404s: from the server with the status, and in the browser', async ({
    page,
    browserErrors,
  }) => {
    const missing = await page.goto(`${express}/pasta/nope`);
    expect(missing?.status()).toBe(404);
    await expect(heading(page)).toHaveText('Page not found');
    await expect(page).toHaveTitle('Not found · Lithent App');
    allow404(browserErrors, '/pasta/nope');

    // Back home, then an unknown address on the client: the same page,
    // inside the same document.
    await page.click('main a[href="/"]');
    await expect(heading(page)).toContainText('Welcome');
    await page.evaluate(() => {
      history.pushState(null, '', '/no/such/page');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(heading(page)).toHaveText('Page not found');
    await expect(page.locator('header')).toHaveCount(1);
    expect(await page.locator('html').count()).toBe(1);
  });
});

test.describe('basic template (SPA, data mode)', () => {
  test('navigates, keeps state per address and shows the 404 page', async ({
    page,
  }) => {
    await page.goto(`${basic}/`);
    await expect(heading(page)).toContainText('Welcome');
    await page.click('a[href="/pasta"]');
    await expect(heading(page)).toContainText('Pasta');
    await page.fill('input[type=search]', 'carb');
    await expect(page.locator('main li')).toHaveCount(1);
    await page.goBack();
    await expect(heading(page)).toContainText('Welcome');
    await page.click('a[href="/soups"]');
    await expect(page.locator('input[type=search]')).toHaveValue('');

    await page.click('main li a >> nth=0');
    await page.click('button[aria-label="More servings"]');
    await page.click('button[aria-pressed]');
    await expect(page.locator('header')).toContainText('★ 1 favorite');

    await page.evaluate(() => {
      history.pushState(null, '', '/pasta/nope');
      dispatchEvent(new PopStateEvent('popstate'));
    });
    await expect(heading(page)).toHaveText('Page not found');
    await expect(page.locator('header')).toHaveCount(1);
  });
});

test.describe('legacy-bridge template (Shared WebMCP + Shadow DOM Widget)', () => {
  test('syncs legacy host DOM, Shadow DOM widget, and agentDraft approval on one bridge', async ({
    page,
  }) => {
    const mimeTypes: Record<string, string> = {
      '.html': 'text/html; charset=utf-8',
      '.js': 'text/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.map': 'application/json; charset=utf-8',
    };
    const server = createServer((req, res) => {
      const reqPath = (req.url || '/').split('?')[0];
      const rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
      const fullPath = resolve(legacyBridgeDist, rel);
      if (!fullPath.startsWith(legacyBridgeDist)) {
        res.writeHead(403).end();
        return;
      }
      try {
        const body = readFileSync(fullPath);
        res.writeHead(200, {
          'content-type':
            mimeTypes[extname(fullPath)] || 'application/octet-stream',
        });
        res.end(body);
      } catch {
        res.writeHead(404).end();
      }
    });
    await new Promise<void>(resolveListen =>
      server.listen(0, '127.0.0.1', () => resolveListen())
    );
    const { port } = server.address() as AddressInfo;

    try {
      await page.goto(`http://127.0.0.1:${port}/`);
      const widget = page.locator('legacy-cart-widget');

      await expect(page.locator('#legacy-status')).toContainText('1 item(s)');
      await expect(widget.locator('.summary')).toContainText('1 item');
      await expect(page.locator('#bridge-tools')).toContainText(
        'legacy_add_item'
      );
      await expect(page.locator('#bridge-tools')).toContainText(
        'cart__proposeCartUpdate'
      );

      // Legacy host click updates both host and Shadow DOM widget
      await page.click('#legacy-add');
      await expect(page.locator('#legacy-status')).toContainText('2 item(s)');
      await expect(widget.locator('.summary')).toContainText('2 items');

      // Widget click updates both widget and legacy host
      await widget.getByRole('button', { name: '+1 from Widget' }).click();
      await expect(page.locator('#legacy-status')).toContainText('3 item(s)');

      // Simulated AI agent proposal runs in draft without mutating live store
      await page.click('#agent-propose');
      await expect(page.locator('#legacy-status')).toContainText('3 item(s)');
      const applyBtn = widget.getByRole('button', {
        name: 'Apply',
        exact: true,
      });
      await expect(applyBtn).toBeVisible();
      await applyBtn.click();

      await expect(page.locator('#legacy-status')).toContainText('5 item(s)');
      await expect(widget.locator('.summary')).toContainText(
        'Express shipping (AI proposal)'
      );
    } finally {
      await new Promise<void>(resolveClose =>
        server.close(() => resolveClose())
      );
    }
  });
});
