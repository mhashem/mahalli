import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Locator, type Page } from '@playwright/test';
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
    page.locator('button, input, select, textarea, a[href], [role=switch]').evaluateAll((all) =>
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
    const all = [
      ...document.querySelectorAll('button:enabled, input:enabled, select, textarea, [tabindex="0"]'),
    ];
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

/** Two thumbs: each one goes down before the one before it is up. */
async function overlapping(page: Page, keys: Locator[]) {
  await keys[0]?.scrollIntoViewIfNeeded();
  const points: { x: number; y: number; id: number }[] = [];
  for (const [id, key] of keys.entries()) {
    const box = await key.boundingBox();
    if (!box) throw new Error('not on the screen');
    points.push({ x: box.x + box.width / 2 + (id % 2) * 6, y: box.y + box.height / 2, id });
  }
  const chrome = await page.context().newCDPSession(page);
  const send = (type: 'touchStart' | 'touchEnd', touchPoints: typeof points) =>
    chrome.send('Input.dispatchTouchEvent', { type, touchPoints });
  for (let i = 0; i < points.length; i++) {
    await send('touchStart', points.slice(Math.max(0, i - 1), i + 1));
    if (i > 0) await send('touchEnd', points.slice(i - 1, i)); // the points that go up
  }
  await send('touchEnd', []);
}

test('two thumbs at once lose no tap, and count none twice', async ({ page }) => {
  const part = (name: string) => page.locator(`[data-show="${name}"]`);
  const pad = part('NumberPad');
  const key = (k: string) => pad.getByRole('button', { name: k, exact: true });
  for (let i = 0; i < 4; i++) await key('امحي').tap();
  await expect(pad.locator('.mh-amount')).toHaveText('0');
  await overlapping(page, [...'12345678'].map(key));
  await expect(pad.locator('.mh-amount')).toHaveText('12345678');
  await key('9').tap();
  await expect(pad.locator('.mh-amount')).toHaveText('123456789');
  const tile = part('ProductTile').getByRole('button', { name: /خبز عربي/ });
  await overlapping(page, [tile, tile, tile, tile]);
  await expect(tile.locator('.mh-tile__qty')).toHaveText(/^\s*6\s/);
  await tile.click();
  await expect(tile.locator('.mh-tile__qty')).toHaveText(/^\s*7\s/);
});

test('a finger that scrolls or leaves the tile adds nothing', async ({ page }) => {
  const tile = page.locator('[data-show="ProductTile"]').getByRole('button', { name: /خبز عربي/ });
  await tile.scrollIntoViewIfNeeded();
  const box = await tile.boundingBox();
  if (!box) throw new Error('not on the screen');
  const chrome = await page.context().newCDPSession(page);
  const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  for (const [dx, dy] of [
    [0, -40],
    [-box.width, 0],
  ] as const) {
    await chrome.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [at] });
    for (const part of [0.25, 0.5, 1])
      await chrome.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{ x: at.x + dx * part, y: at.y + dy * part }],
      });
    await chrome.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  }
  await expect(tile.locator('.mh-tile__qty')).toHaveText(/^\s*2\s/);
});

test('after a wrong PIN that took time to check, the keyboard still types', async ({ page }) => {
  const pad = page.locator('[data-show="PinPad"]');
  // the last digit is pressed on its own key, so the focus is on a key while the pad waits
  for (const k of ['1', '2', '3', '4'])
    await pad.getByRole('button', { name: k, exact: true }).press('Enter');
  await expect(pad.getByRole('alert')).toHaveText('الرقم غلط، جرّب مرة تانية');
  await page.keyboard.type('56');
  await expect(pad.getByRole('status')).toContainText('انكتب 2 من 4');
});

test('a sheet starts on the field that asks for it, and a long one on a place we can see', async ({
  page,
}) => {
  await page.getByRole('button', { name: 'افتح Sheet' }).click();
  await expect(page.getByRole('dialog').getByLabel('الاسم')).toBeFocused();
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'افتح لايحة' }).focus();
  await page.keyboard.press('Enter');
  const body = page.getByRole('dialog').locator('.mh-modal__body');
  expect(await body.evaluate((x) => x.scrollHeight > x.clientHeight)).toBe(true);
  await expect(page.getByRole('dialog').getByRole('button', { name: 'رجوع' })).toBeFocused();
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
