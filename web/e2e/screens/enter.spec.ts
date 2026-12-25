import { expect } from '@playwright/test';
import {
  button,
  check,
  enroll,
  fill,
  openInvoice,
  openShop,
  pin,
  signIn,
  test,
  tile,
  TOKEN,
} from './site.ts';

const history = (page: import('@playwright/test').Page) =>
  page.evaluate(() => ({
    address: location.href,
    entries: window.history.length,
    state: window.history.state,
  }));

test('the owner’s address makes a till at once, and the code leaves the address bar and the history', async ({
  page,
  site,
}) => {
  await page.goto(`${site.url}#enroll=${TOKEN}`);
  await expect(button(page, 'بعدين')).toBeVisible();
  expect((await history(page)).address).toBe(site.url);
  await page.goto(`${site.url}customer`);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'مين عم يشتغل؟' })).toBeVisible();
  expect((await history(page)).address).toBe(site.url);
});

test('a code opened on a page that is there already leaves the address bar too', async ({ page, site }) => {
  await openShop(page, site);
  site.server.enroll('b2'.repeat(32));
  await page.evaluate((code) => (location.hash = `enroll=${code}`), 'b2'.repeat(32));
  await expect(page.getByText('انربط الجهاز: الكاشير')).toBeVisible();
  expect((await history(page)).address).toBe(site.url);
});

test('a pasted code or address works; a wrong one, an old one and no internet say what to do', async ({
  page,
  site,
  context,
}) => {
  await page.goto(site.url);
  const box = page.getByLabel('رمز الجهاز');
  const link = button(page, 'اربط الجهاز');
  await expect(box).toBeVisible();
  await check(page);
  await box.fill('خبز');
  await link.click();
  await expect(page.getByText('هيدا مش رمز محلّي')).toBeVisible();
  await box.fill('c3'.repeat(32));
  await link.click();
  await expect(page.getByText('هالرمز ما بقى يشتغل')).toBeVisible();
  await context.setOffline(true);
  await box.fill(`https://example.com/#enroll=${TOKEN}`);
  await link.click();
  await expect(page.getByText('ما في إنترنت هلّق')).toBeVisible();
  await context.setOffline(false);
  await expect(box).toHaveValue(new RegExp(TOKEN)); // nobody pastes it twice
  await link.click();
  await expect(button(page, 'بعدين')).toBeVisible();
  await check(page);
});

test('the camera reads the owner’s QR', async ({ page, site }) => {
  await page.addInitScript((text) => {
    const canvas = document.createElement('canvas');
    navigator.mediaDevices.getUserMedia = () => Promise.resolve(canvas.captureStream());
    HTMLMediaElement.prototype.play = () => Promise.resolve();
    let looks = 0;
    class Reader {
      detect = () => Promise.resolve(++looks < 3 ? [] : [{ rawValue: text }]);
    }
    Object.assign(window, { BarcodeDetector: Reader });
  }, `${'https://example.com/'}#enroll=${TOKEN}`);
  await page.goto(site.url);
  await button(page, 'صوّر الرمز').click();
  await expect(button(page, 'بعدين')).toBeVisible();
});

test('5 wrong PINs wait 30 seconds, also after a reload', async ({ page, site }) => {
  await enroll(page, site);
  await page.clock.install();
  await check(page);
  for (let i = 0; i < 4; i++) {
    await pin(page, '9999');
    await expect(page.getByText('الرقم غلط، جرّب مرة تانية')).toBeVisible();
    await expect(button(page, '1')).not.toHaveAttribute('aria-disabled');
  }
  await pin(page, '9999');
  await expect(page.getByText(/استنّى (30|29) ثانية/)).toBeVisible();
  await page.reload();
  await expect(page.getByText(/استنّى \d+ ثانية/)).toBeVisible();
  await page.keyboard.type('1234');
  await expect(page.getByRole('searchbox')).toBeHidden();
  await page.clock.fastForward(31_000);
  await expect(page.getByText(/استنّى/)).toBeHidden();
  await signIn(page);
});

test('a second tab does not give more tries', async ({ page, site, context }) => {
  await enroll(page, site);
  const second = await context.newPage();
  await second.goto(site.url);
  await expect(button(second, '1')).toBeVisible();
  for (let i = 0; i < 5; i++) {
    await pin(page, '9999');
    if (i < 4) await expect(button(page, '1')).not.toHaveAttribute('aria-disabled');
  }
  await expect(page.getByText(/استنّى \d+ ثانية/)).toBeVisible();
  await pin(second, '1234'); // the right one, too early
  await expect(second.getByText(/استنّى \d+ ثانية/)).toBeVisible();
});

test('the screen locks after the time set and keeps the invoice', async ({ page, site }) => {
  await enroll(page, site);
  await page.evaluate(() => localStorage.setItem('mahalli-lock-minutes', '2'));
  await page.clock.install();
  await signIn(page);
  await tile(page, 'كولا').click();
  await page.clock.fastForward(100_000);
  await tile(page, 'كولا').click(); // a touch starts the time again
  await page.clock.fastForward(100_000);
  await expect(page.getByRole('searchbox')).toBeVisible();
  await page.clock.fastForward(30_000);
  await expect(page.getByRole('heading', { name: 'مين عم يشتغل؟' })).toBeVisible();
  await signIn(page, 'رنا');
  await expect(tile(page, 'كولا')).toContainText('2 بالفاتورة');
});

test('offline from the first open: PIN, sale, undo and reload work, and a sign says how many wait', async ({
  page,
  site,
  context,
}) => {
  await enroll(page, site);
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
  await context.setOffline(true);
  const before = site.events().length;
  await signIn(page);
  await fill(page);
  await page.reload();
  await signIn(page);
  await openInvoice(page);
  await button(page, 'قبض').click();
  await button(page, 'تمّت البيعة').click();
  await expect(button(page, /بلا إنترنت \(1 ناطر\)/)).toBeVisible();
  await button(page, 'غلطت؟ تراجع عن البيعة').click();
  await button(page, 'قبض').click();
  await button(page, 'بطاقة').click();
  await expect(button(page, /بلا إنترنت \(3 ناطر\)/)).toBeVisible();
  await check(page);
  await button(page, /بلا إنترنت/).click();
  await expect(page.getByText('البيع ماشي بلا إنترنت')).toBeVisible();
  await check(page);
  expect(site.events()).toHaveLength(before);
  await context.setOffline(false);
  await expect.poll(() => site.events().length).toBe(before + 3);
  expect(site.state().sales.map((s) => s.pay)).toEqual(['card']);
});

test('a clock that is wrong by minutes says so; a small difference does not', async ({ page, site }) => {
  site.clockOff = -10 * 60_000;
  await openShop(page, site);
  await expect(page.getByText('ساعة الجهاز سابقة 10 دقيقة')).toBeVisible();
  await check(page);
  site.clockOff = 60_000;
  await page.reload();
  await signIn(page);
  await expect(button(page, 'في إنترنت')).toBeVisible();
  await page.waitForTimeout(300);
  await expect(page.getByText(/ساعة الجهاز/)).toBeHidden();
});

test('a till the owner stopped goes on selling and takes a new code where it says so', async ({
  page,
  site,
}) => {
  await openShop(page, site);
  site.server.tokens.clear();
  await fill(page);
  await openInvoice(page);
  await button(page, 'قبض').click();
  await button(page, 'تمّت البيعة').click();
  await button(page, 'الجهاز موقّف (1 ناطر)').click();
  site.server.enroll(TOKEN.replaceAll('a', 'd'));
  await page.getByLabel('رمز الجهاز').fill(TOKEN.replaceAll('a', 'd'));
  await button(page, 'اربط الجهاز').click();
  await expect(button(page, 'في إنترنت')).toBeVisible();
  await expect.poll(() => site.state().sales.length).toBe(1);
});

test('the browser’s offer to install is ours to make, right after the code and later on the lock', async ({
  page,
  site,
}) => {
  await page.goto(`${site.url}#enroll=${TOKEN}`);
  await expect(button(page, 'بعدين')).toBeVisible();
  const offer = () =>
    page.evaluate(() => {
      const offered = new Event('beforeinstallprompt', { cancelable: true });
      Object.assign(offered, { prompt: () => Promise.resolve(Object.assign(window, { asked: true })) });
      dispatchEvent(offered);
      return offered.defaultPrevented;
    });
  expect(await offer()).toBe(true);
  await button(page, 'نزّله على هالجهاز').click();
  await expect(page.getByRole('heading', { name: 'مين عم يشتغل؟' })).toBeVisible();
  expect(await page.evaluate(() => 'asked' in window)).toBe(true);
  await expect(button(page, 'نزّله على هالجهاز')).toBeHidden(); // an offer works once
  await offer();
  await expect(button(page, 'نزّله على هالجهاز')).toBeVisible();
  await button(page, 'كل الشاشة').click();
  await expect.poll(() => page.evaluate(() => document.fullscreenElement !== null)).toBe(true);
});
