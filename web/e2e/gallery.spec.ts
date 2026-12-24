import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import * as ui from '../src/ui/index.ts';
import { GALLERY } from './where.ts';

test.beforeEach(async ({ page }) => {
  await page.goto(GALLERY);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
});
const faults = async (page: Page) =>
  (await new AxeBuilder({ page }).analyze()).violations.map((v) => [v.id, v.nodes.map((n) => n.html)]);

test('shows every component there is', async ({ page }) => {
  const shown = await page
    .locator('[data-show]')
    .evaluateAll((a) => a.map((x) => x.getAttribute('data-show')));
  expect(shown.toSorted()).toEqual(Object.keys(ui).toSorted());
});

test('axe finds nothing, with and without a sheet or a dialog', async ({ page }) => {
  expect(await faults(page)).toEqual([]);
  for (const name of ['افتح Sheet', 'افتح Dialog']) {
    await page.getByRole('button', { name }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.waitForFunction(() => document.getAnimations().length === 0);
    expect(await faults(page)).toEqual([]);
    await page.keyboard.press('Escape');
  }
});

test('nothing to tap is smaller than 48 px', async ({ page }) => {
  const measure = () =>
    page.locator('button, input, a[href], [role=switch]').evaluateAll((all) =>
      all
        .filter((x) => x.checkVisibility())
        .map((x) => ({ name: x.textContent || x.outerHTML, box: x.getBoundingClientRect() }))
        .filter(({ box }) => box.width < 48 || box.height < 48)
        .map(({ name, box }) => `${name}: ${box.width}x${box.height}`),
    );
  expect(await measure()).toEqual([]);
  await page.getByRole('button', { name: 'افتح Sheet' }).click();
  expect(await measure()).toEqual([]);
});

test('the keyboard reaches everything, and we see where it is', async ({ page }) => {
  const count = await page.evaluate(() => {
    const all = [...document.querySelectorAll('button:enabled, input:enabled, [tabindex="0"]')];
    const seen = all.filter((x) => x.checkVisibility());
    seen.forEach((x, i) => x.setAttribute('data-stop', String(i)));
    return seen.length;
  });
  expect(count).toBeGreaterThan(40);
  const reached = new Set<string>();
  const unseen: string[] = [];
  for (let i = 0; i < count; i++) {
    await page.keyboard.press('Tab');
    const at = await page.evaluate(() => {
      const x = document.activeElement as HTMLElement;
      const s = getComputedStyle(x);
      return { stop: x.dataset.stop ?? x.tagName, ring: `${s.outlineStyle} ${s.outlineWidth}` };
    });
    reached.add(at.stop);
    if (at.ring !== 'solid 3px') unseen.push(`${at.stop} ${at.ring}`);
  }
  expect(unseen).toEqual([]);
  expect(reached.size).toBe(count);
});

for (const kind of ['Sheet', 'Dialog']) {
  test(`${kind} keeps the keyboard inside, closes with Escape or a tap outside, and gives the focus back`, async ({
    page,
  }) => {
    const opener = page.getByRole('button', { name: `افتح ${kind}` });
    const box = page.getByRole('dialog');
    await opener.click();
    await expect(box).toBeVisible();
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      const out = await page.evaluate(
        () => document.activeElement !== document.body && !document.activeElement?.closest('dialog'),
      );
      expect(out).toBe(false);
    }
    await page.keyboard.press('Escape');
    await expect(box).toBeHidden();
    await expect(opener).toBeFocused();
    await opener.click();
    await expect(box).toBeVisible();
    await page.mouse.click((page.viewportSize()?.width ?? 0) - 5, 5);
    await expect(box).toBeHidden();
  });
}

test('nothing moves for a person who asked for less motion', async ({ page }) => {
  // the style, not a running animation, which may be over on a slow machine
  const moves = () => page.getByRole('dialog').evaluate((x) => getComputedStyle(x).animationName);
  await page.getByRole('button', { name: 'افتح Sheet' }).click();
  expect(await moves()).not.toBe('none');
  await page.keyboard.press('Escape');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.getByRole('button', { name: 'افتح Sheet' }).click();
  expect(await moves()).toBe('none');
});

/** Puts other markup around every amount in the box, and gives a picture of it. */
async function pictureWith(page: Page, style: string) {
  const box = page.getByTestId('bidi');
  await box.locator('bdi, [data-amount]').evaluateAll((all, css) => {
    for (const old of all) {
      const amount = document.createElement('span');
      amount.dataset.amount = '';
      amount.style.cssText = css;
      amount.textContent = '$1,234.56';
      old.replaceWith(amount);
    }
  }, style);
  return box.screenshot();
}

test('$1,234.56 reads in order next to Arabic words', async ({ page }, info) => {
  const box = page.getByTestId('bidi');
  await expect(box).toContainText('$1,234.56');
  const shown = await box.screenshot();
  await info.attach('money', { body: shown, contentType: 'image/png' });
  // drawn sign by sign from the left, whatever is around it: what a person must see
  const inOrder = await pictureWith(page, 'unicode-bidi: isolate-override; direction: ltr');
  expect(shown.equals(inOrder)).toBe(true);
  // and without any care, the $ jumps to the other side: the pictures can tell the difference
  const careless = await pictureWith(page, '');
  expect(shown.equals(careless)).toBe(false);
});

test('the page never scrolls sideways, down to a 320 px phone', async ({ page }) => {
  const width = () => page.evaluate(() => document.documentElement.scrollWidth);
  expect(await width()).toBe(page.viewportSize()?.width);
  await page.setViewportSize({ width: 320, height: 640 });
  expect(await width()).toBe(320);
});
