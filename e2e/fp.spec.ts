import type { AgentBridge } from 'lithent/agent';
import { test, expect, ready } from './test';

declare global {
  interface Window {
    cartBridge: AgentBridge;
    widgetBridge: AgentBridge;
  }
}
test('UI and tools share committed state across draft approval and Live', async ({
  page,
}, info) => {
  await ready(page, '/packages/fp/e2e/index.html', info.project.name);
  const cart = () => page.evaluate(() => window.cartBridge.getState());
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  expect(await cart()).toEqual({ cart: { quantity: 2 } });
  const add = () => page.evaluate(() => window.cartBridge.callTool('add', {}));
  expect(await add()).toMatchObject({ ok: true, value: { pending: true } });
  await expect(
    page.getByText('store.quantity', { exact: false })
  ).toBeVisible();
  expect(await cart()).toEqual({ cart: { quantity: 2 } });
  await page.getByText('Discard', { exact: true }).click();
  expect(await cart()).toEqual({ cart: { quantity: 2 } });
  await add();
  await page.getByText('Apply', { exact: true }).click();
  await expect(page.locator('output')).toHaveText('3');
  expect(await cart()).toEqual({ cart: { quantity: 3 } });
  // A person can independently make the exact edit the agent proposed.
  await add();
  await expect(page.getByText('Apply', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Add', exact: true }).click();
  await expect(page.getByText('Apply', { exact: true })).toHaveCount(0);
  expect(await add()).toMatchObject({ ok: true, value: { pending: true } });
  await page.getByText('Discard', { exact: true }).click();
  expect(await cart()).toEqual({ cart: { quantity: 4 } });
  const button = page.frameLocator('iframe').locator('button');
  await button.click();
  await expect
    .poll(() => page.evaluate(() => window.widgetBridge?.getState()))
    .toEqual({ count: 2 });
  await page.evaluate(() => window.widgetBridge.callTool('add', {}));
  await expect(button).toHaveText('3');
});
