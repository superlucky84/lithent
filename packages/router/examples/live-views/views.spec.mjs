import { test, expect } from '@playwright/test';
test('a saved view and its promoted SSR route use the same authorized data', async ({
  page,
  request,
}) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/views/orders');
  const frame = page.frameLocator('iframe');
  await expect(frame.locator('h1')).toHaveText('Orders 0');
  await expect(page.locator('iframe')).toHaveAttribute(
    'sandbox',
    'allow-scripts'
  );
  await page.getByRole('button', { name: 'Add order' }).click();
  await expect(frame.locator('h1')).toHaveText('Orders 1');
  await page.reload();
  await expect(frame.locator('h1')).toHaveText('Orders 1');
  const html = await (await request.get('/summary')).text();
  expect(html).toContain('Orders 1');
  // The SSR form is visible before router.ready() finishes its module imports.
  // Navigating away at that point can cancel WebKit's pending import.
  const hydrated = () =>
    expect(page.locator('html')).toHaveAttribute('data-hydrated', 'true');
  await page.goto('/summary');
  await hydrated();
  await expect(page.locator('iframe')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add order' }).click();
  await expect(page.locator('h1')).toHaveText('Orders 2');
  await hydrated();
  expect(errors).toEqual([]);
});
