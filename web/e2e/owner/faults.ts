import { AxeBuilder } from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

const PICTURES = process.env.PICTURES;
/** Where to look at the screens: `PICTURES=/tmp/owner npx playwright test e2e/owner/every-page.spec.ts` */
const picture = async (page: Page, where: string) => {
  if (!PICTURES) return;
  const name = where.replace(/[^\p{L}\d]+/gu, '-');
  await page.screenshot({ path: `${PICTURES}/${page.viewportSize()?.width}${name}.png` });
};

/** Fails when axe finds something, a button is too small for a thumb, or the page hangs over its side. */
export async function faults(page: Page, where: string, axe = true) {
  await expect(page.getByText('عم نجيب المعلومات')).toHaveCount(0);
  await page.waitForFunction(() => document.getAnimations().length === 0);
  await picture(page, where);
  const { violations } = axe ? await new AxeBuilder({ page }).analyze() : { violations: [] };
  expect(
    violations.map((v) => [v.id, v.nodes.map((n) => n.html)]),
    where,
  ).toEqual([]);
  const small = await page.locator('button, input, a[href]').evaluateAll((all) =>
    all
      .filter((x) => x.checkVisibility())
      .map((x) => ({ name: x.textContent, box: x.getBoundingClientRect() }))
      .filter(({ box }) => box.width < 48 || box.height < 48)
      .map(({ name, box }) => `${name}: ${box.width}x${box.height}`),
  );
  expect(small, where).toEqual([]);
  const over = await page.evaluate(() => {
    const main = document.querySelector('main');
    return [document.documentElement, main].map((x) => (x ? x.scrollWidth - x.clientWidth : 0));
  });
  expect(over, where).toEqual([0, 0]);
}
