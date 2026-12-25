import type { AxTapeV1 } from '@axtape/core';
import type { AxtapeMcpHandler } from '@axtape/core/mcp';
import type { Page } from 'playwright-core';
import type { Bug } from '../bugs.ts';

/**
 * Bugs that one meets in development. The race is met in production, where the
 * customer sends the tape (`leaveReport` in bugs.ts).
 */
export type DevelopmentBug = Exclude<Bug['id'], 'race'>;

/** On a narrower page the buttons of axtape cover the tabs of the shop. */
export const viewport = { width: 1280, height: 844 };

const tab = (page: Page, name: string) =>
  page.locator('nav[aria-label="Main"] a', { hasText: name });

/** What a person does until the bug is on the screen. */
const steps: Record<
  DevelopmentBug,
  (page: Page, origin: string) => Promise<void>
> = {
  async blocker(page, origin) {
    await page.goto(`${origin}/account`);
    await page.getByLabel('Name').fill('Mina Kim');
    await tab(page, 'Shop').click();
  },
  async overlay(page, origin) {
    await page.goto(`${origin}/products/silver-needle`);
    await page.getByRole('button', { name: 'Add to cart' }).click();
    const message = page.locator('[role=status] >> text=is in your cart');
    await message.waitFor();
    await tab(page, 'Cart').click();
    await message.waitFor({ state: 'detached' });
    const button = page.getByRole('button', { name: 'Place order' });
    const { x, y, width, height } = (await button.boundingBox())!;
    await page.mouse.click(x + width / 2, y + height / 2);
  },
  async scroll(page, origin) {
    const offer = page.getByText('Spring harvest week');
    await page.goto(origin);
    await offer.waitFor();
    await page.evaluate(() => window.scrollTo(0, 1200));
    // axtape waits for the end of a scroll before it writes it down.
    await page.waitForTimeout(500);
    await page.getByRole('heading', { name: 'Jasmine Pearls' }).click();
    await page.locator('.product').waitFor();
    await page.waitForTimeout(500);
    await page.goBack();
    await offer.waitFor();
  },
};

/**
 * Meets a bug and presses "Send to Agent". Resolves to what the agent gets
 * that waits for it.
 */
export const handOver = async (
  bug: DevelopmentBug,
  page: Page,
  origin: string,
  mcp: AxtapeMcpHandler
): Promise<AxTapeV1> => {
  const meetAndSend = async () => {
    await steps[bug](page, origin);
    // Nothing on the screen says that the tape has the last step.
    await page.waitForTimeout(500);
    await page.getByRole('button', { name: 'Send to Agent' }).click();
  };
  const [{ payload, isError }] = await Promise.all([
    mcp.callTool('axtape_wait_for_tape', { timeoutMs: 30_000 }),
    meetAndSend(),
  ]);
  const { tape } = payload as { tape?: AxTapeV1 };
  if (isError || !tape)
    throw new Error(`No tape arrived: ${JSON.stringify(payload)}`);
  return tape;
};
