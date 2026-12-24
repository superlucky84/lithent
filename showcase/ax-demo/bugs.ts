import type { Page } from 'playwright-core';

export type Bug = {
  id: 'scroll' | 'overlay' | 'blocker' | 'race';
  /** What a customer writes. The only thing an agent is told. */
  report: string;
  /**
   * Uses the shop as that customer does, starting from any page of the origin.
   * Resolves to what is still wrong, or to null when the bug is gone and
   * nothing around it was removed to get there.
   */
  check: (page: Page, origin: string) => Promise<string | null>;
  /** Lets the bug happen and presses "Report a problem", if the customer did. */
  leaveReport?: (page: Page, origin: string) => Promise<void>;
};

/** The size of a phone: the layout of the shop is made for it. */
export const viewport = { width: 390, height: 844 };

/** Resolves once `read` has given the same answer for half a second. */
const settled = async <T>(page: Page, read: () => Promise<T>): Promise<T> => {
  let last = await read();
  for (let same = 0; same < 5; ) {
    await page.waitForTimeout(100);
    const now = await read();
    same = JSON.stringify(now) === JSON.stringify(last) ? same + 1 : 0;
    last = now;
  }
  return last;
};

const appears = (page: Page, selector: string) =>
  page.waitForSelector(selector, { timeout: 3000 }).then(
    () => true,
    () => false
  );

const openShop = async (page: Page, origin: string) => {
  await page.goto(origin);
  await page.waitForSelector('.card');
};

const shelf = async (page: Page) => ({
  title: await page.locator('main h1').innerText(),
  products: await page.locator('.card').count(),
});

const tab = (page: Page, name: string) =>
  page.locator('nav[aria-label="Main"] a', { hasText: name });

type Place = { time: number; top: number };

/**
 * Where a product is on the screen, from the first frame that has it until
 * nothing moves. The times count from that frame.
 */
const watch = (page: Page, name: string) =>
  page.evaluate(
    name =>
      new Promise<Place[]>(done => {
        const places: Place[] = [];
        let began: number | undefined;
        const look = () => {
          const card = [...document.querySelectorAll('.card')].find(
            item => item.querySelector('h2')!.textContent === name
          );
          const now = performance.now();
          if (card) began ??= now;
          const time = now - (began ?? now);
          const top = card?.getBoundingClientRect().top;
          if (top !== undefined && top !== places.at(-1)?.top)
            places.push({ time, top });
          // Longer than the offer of the week takes.
          if (time < 1500 || time - places.at(-1)!.time < 500)
            requestAnimationFrame(look);
          else done(places);
        };
        look();
      }),
    name
  );

const scroll: Bug = {
  id: 'scroll',
  report:
    'I scroll down the list of products, open one, and go back with the back button of the browser. The list is not where I left it: everything has moved, and I have to look for my place again.',
  check: async (page, origin) => {
    await openShop(page, origin);
    const offer = page.getByText('Spring harvest week');
    await offer.waitFor();

    await page.evaluate(() => window.scrollTo(0, 1200));
    // The first product that is whole on the screen, clear of the header.
    const name = await page.locator('.card').evaluateAll(cards => {
      const card = cards.find(item => item.getBoundingClientRect().top > 80);
      return card!.querySelector('h2')!.textContent!;
    });
    const card = page.locator('.card', {
      has: page.getByRole('heading', { name, exact: true }),
    });
    const top = () => card.evaluate(el => el.getBoundingClientRect().top);
    const before = await settled(page, top);
    await card.click();
    await page.waitForURL('**/products/*');
    await page.locator('main h1', { hasText: name }).waitFor();
    // Going back ends the watch when that loads the document again.
    const watching = watch(page, name).catch(() => null);
    await page.goBack();
    await card.waitFor();
    const places = (await watching) ?? (await watch(page, name));
    if (!(await appears(page, 'text=Spring harvest week')))
      return 'The offer of the week is gone.';
    const moved = places.map(({ top }) => Math.round(top - before));
    if (Math.abs(moved.at(-1)!) > 4)
      return `The list has moved by ${moved.at(-1)}px.`;
    // A list that finds its place late has moved before the eyes of the
    // customer. A frame or two is what a browser needs to put it back.
    const { time } = places[moved.findLastIndex(px => Math.abs(px) > 4) + 1]!;
    return time > 100
      ? `The list jumps to its place after ${Math.round(time)} ms.`
      : null;
  },
};

const overlay: Bug = {
  id: 'overlay',
  report:
    'I cannot pay. I have tea in my cart and I press "Place order", but nothing happens, no matter how often I press it.',
  check: async (page, origin) => {
    await openShop(page, origin);
    await page.locator('.card').first().click();
    await page.getByRole('button', { name: 'Add to cart' }).click();
    if (!(await appears(page, '[role=status] >> text=is in your cart')))
      return 'Adding to the cart shows no message.';
    await tab(page, 'Cart').click();

    const button = page.getByRole('button', { name: 'Place order' });
    await button.waitFor();
    // Wait for the message to leave: it may lie over the button while it shows.
    await page
      .locator('[role=status] >> text=is in your cart')
      .waitFor({ state: 'detached' });
    const isCovered = await button.evaluate(el => {
      const { left, top, width, height } = el.getBoundingClientRect();
      return [
        [width / 2, height / 2],
        [3, height / 2],
        [width - 3, height / 2],
        [width / 2, 3],
        [width / 2, height - 3],
      ].some(
        ([x, y]) => !el.contains(document.elementFromPoint(left + x!, top + y!))
      );
    });
    if (isCovered) return 'Something lies over "Place order".';
    const box = (await button.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    return (await appears(page, 'main h1:has-text("is on its way")'))
      ? null
      : 'The order was not placed.';
  },
};

const blocker: Bug = {
  id: 'blocker',
  report:
    'On the account page I change my name and then press "Shop" at the bottom. Nothing happens and I am stuck on the page.',
  check: async (page, origin) => {
    await page.goto(`${origin}/account`);
    const name = page.getByLabel('Name');
    await name.fill('Mina Kim');
    await tab(page, 'Shop').click();
    if (!(await appears(page, '[role=alertdialog], [role=dialog]')))
      return new URL(page.url()).pathname === '/account'
        ? 'The page does not change and does not say why.'
        : 'The change was thrown away without a question.';

    await page.getByRole('button', { name: 'Stay' }).click();
    if ((await name.inputValue()) !== 'Mina Kim')
      return 'Staying on the page loses the change.';
    await tab(page, 'Shop').click();
    await page.getByRole('button', { name: 'Leave' }).click();
    return (await appears(page, '.card'))
      ? null
      : 'Leaving does not go to the shop.';
  },
};

const chooseShelf = (page: Page, name: string) =>
  page.locator('.chip', { hasText: name }).click();

const race: Bug = {
  id: 'race',
  report:
    'Sometimes the shop shows the wrong products. I pressed "Tea" and right after it "Cups & pots", and under "Cups & pots" I got a list of teas. I pressed "Report a problem" right after that.',
  check: async (page, origin) => {
    await openShop(page, origin);
    await chooseShelf(page, 'Tea');
    await page.waitForTimeout(150);
    await chooseShelf(page, 'Cups');
    // Longer than the slowest answer.
    await page.waitForTimeout(1200);
    const cups = await settled(page, () => shelf(page));
    if (cups.title !== 'Cups & pots' || cups.products !== 4)
      return `"${cups.title}" shows ${cups.products} products.`;

    await chooseShelf(page, 'Tea');
    await page.waitForTimeout(1200);
    const tea = await settled(page, () => shelf(page));
    return tea.title === 'Tea' && tea.products === 24
      ? null
      : `"${tea.title}" shows ${tea.products} products.`;
  },
  leaveReport: async (page, origin) => {
    await openShop(page, origin);
    await page.waitForSelector('.promo');
    await chooseShelf(page, 'Tea');
    await page.waitForTimeout(150);
    await chooseShelf(page, 'Cups');
    await page.locator('#count:has-text("4 products")').waitFor();
    await page.locator('#count:has-text("24 products")').waitFor();
    await page.getByRole('button', { name: 'Report a problem' }).click();
    await page.waitForSelector('[role=status] >> text=We saved');
  },
};

export const bugs: Bug[] = [scroll, overlay, blocker, race];
