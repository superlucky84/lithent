import { test, expect } from '@playwright/test';
import { generate, prompt } from './adapter.mjs';
import { readFileSync } from 'node:fs';
test('legacy confirmation and widget draft share one store with React and Vue', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto('/');
  const check = async value => {
    for (const name of ['React', 'Vue', 'Lithent'])
      await expect(
        page.getByText(name + ' cart ' + value, { exact: true })
      ).toBeVisible();
  };
  const click = name => page.getByRole('button', { name, exact: true }).click();
  await check(1);
  await click('Add one');
  await check(2);
  await click('Prepare prompt');
  await expect(page.locator('#prompt')).toContainText('legacyAdd');
  await page.getByLabel('Proposed action').fill('{"name":"legacyAdd"}');
  await click('Preview adapter');
  await expect(page.locator('#code')).toHaveText(
    readFileSync(new URL('./generated.mjs', import.meta.url), 'utf8')
  );
  await click('Call legacy add');
  await click('Cancel');
  await check(2);
  await click('Call legacy add');
  await click('Approve');
  await check(3);
  await click('Propose one more');
  await expect(page.getByText('store.quantity 3 → 4')).toBeVisible();
  await check(3);
  await click('Discard');
  await expect(page.getByText('Discard')).toHaveCount(0);
  await check(3);
  await click('Propose one more');
  await click('Apply');
  await check(4);
  await click('Empty cart');
  await check(0);
  expect(errors).toEqual([]);
});
test('Pick limits generated actions and drops unrelated tape content', () => {
  const read = name => readFileSync(new URL(name, import.meta.url), 'utf8');
  const tape = JSON.parse(read('click.json'));
  tape.events.push({ kind: 'tap', target: { selector: '#clear' } });
  tape.pinnedTarget = {
    target: { selector: '#add' },
    htmlComments: ['private'],
  };
  expect(prompt(tape)).not.toContain('private');
  expect(() => generate(tape, { name: 'legacyClear' })).toThrow();
  expect(generate(tape, { name: 'legacyAdd' })).toBe(read('generated.mjs'));
});

test('a replacement owns the scope and moving it to a frame revokes page access', async ({
  page,
}) => {
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  const widget = page.locator('cart-review');
  await expect(widget).toContainText('Lithent cart 1');
  await widget.evaluate(el =>
    el.replaceWith(document.createElement('cart-review'))
  );
  await expect(widget).toContainText('Lithent cart 1');
  await page.locator('#propose').click();
  await page.getByRole('button', { name: 'Discard' }).click();
  await widget.evaluate(el => {
    const frame = document.createElement('iframe');
    document.body.append(frame);
    frame.contentDocument.body.append(el);
  });
  await expect(
    page.frameLocator('iframe').locator('cart-review')
  ).toContainText('Lithent cart 1');
  await page.locator('#propose').click();
  await expect(page.locator('#status')).toHaveText('NOT_FOUND');
  expect(errors).toEqual([]);
});
