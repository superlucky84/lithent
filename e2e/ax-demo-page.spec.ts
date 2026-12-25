import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Results } from '../showcase/ax-demo/measure/results';
import { test, expect } from './test';

// showcase/ax-demo/dist: the page about what an agent gets (docs/ax-demo/
// DESIGN.md DC-7). ax-demo.spec.ts compares its tapes with new ones.

const demo = resolve(import.meta.dirname, '../showcase/ax-demo');
const readJson = async (file: string) =>
  JSON.parse(await readFile(resolve(demo, file), 'utf8'));

const middle = (values: number[]) =>
  values.sort((a, b) => a - b)[(values.length - 1) / 2];

for (const file of ['index.html', 'index.ko.html'])
  test.describe(file, () => {
    test.beforeEach(({ page }) =>
      page.goto(pathToFileURL(resolve(demo, 'dist', file)).href).then(() => {})
    );

    test('ax demo page: every bug has its picture, its tape and a cause', async ({
      page,
    }) => {
      for (const bug of ['blocker', 'overlay', 'scroll', 'race']) {
        const section = page.locator(`#${bug}`);
        await expect(section.locator('.cause').last()).toContainText(
          file === 'index.html' ? 'Cause: ' : '원인: '
        );
        const tape = await section.locator('details code').textContent();
        expect(JSON.parse(tape!)).toEqual(
          await readJson(`handoff/recorded/${bug}.json`)
        );
        const picture = section.getByRole('img');
        await picture.scrollIntoViewIfNeeded();
        await expect
          .poll(() =>
            picture.evaluate((img: HTMLImageElement) => img.naturalWidth)
          )
          .toBeGreaterThan(0);
      }
      const replays = page.locator('.replays p');
      await expect(replays.first()).toContainText('REPRODUCED');
      await expect(replays.first()).toContainText(/: 24 products$/);
      await expect(replays.last()).toContainText('FIXED');
      await expect(replays.last()).toContainText(/: 4 products$/);
    });

    test('ax demo page: the numbers are the measured ones', async ({
      page,
    }) => {
      const results: Results[] = await Promise.all(
        ['sonnet-5-6', 'haiku-5-5'].map(model =>
          readJson(`results/claude-${model}/results.json`)
        )
      );
      const runs = results.flatMap(result => result.runs);
      const fixed = runs.filter(run => run.fixed).length;
      const limits = page.locator('#limits');
      await expect(limits.locator('strong')).toContainText(
        file === 'index.html'
          ? `${fixed} of ${runs.length} runs`
          : `${runs.length}번 중 ${fixed}번`
      );

      for (const bug of ['blocker', 'overlay', 'scroll', 'race']) {
        const calls = results.flatMap(result =>
          ['screenshots', 'axtape', 'lithent'].map(setup => {
            const same = result.runs.filter(
              run => run.bug === bug && run.setup === setup
            );
            expect(same).toHaveLength(5);
            return `${middle(
              same.map(({ tools }) =>
                Object.values(tools).reduce((sum, count) => sum + count, 0)
              )
            )}`;
          })
        );
        await expect(limits.locator(`[data-bug=${bug}] td`)).toHaveText(calls);
      }
    });

    test('ax demo page: it fits on a phone, and leads to the other language', async ({
      page,
    }) => {
      await page.setViewportSize({ width: 360, height: 740 });
      expect(
        await page.evaluate(() => document.documentElement.scrollWidth)
      ).toBe(360);
      await page.locator('header a').click();
      const other = file === 'index.html' ? 'ko' : 'en';
      await expect(page.locator('html')).toHaveAttribute('lang', other);
    });
  });
