import { expect, type Page } from '@playwright/test';
import { barcodeOf } from '../../test/screens/shop.ts';
import { RANA } from '../../test/till/shop.ts';
import {
  button,
  enroll,
  fill,
  goTo,
  isPhone,
  openInvoice,
  openShop,
  pin,
  signIn,
  test,
  tile,
} from './site.ts';

/** As a scanner types: every key at once, and Enter. */
const scan = async (page: Page, code: string) => {
  await page.keyboard.type(code);
  await page.keyboard.press('Enter');
};
const shelf = (page: Page) => page.getByRole('searchbox', { name: 'فتّش عن غرض' });
const paying = (page: Page) => page.getByRole('region', { name: 'قبض' });
const pay = async (page: Page) => {
  await fill(page);
  await openInvoice(page);
  await button(page, 'قبض').click();
};
/** The history moves a moment after the tap that closed something. */
const back = async (page: Page) => {
  await page.waitForTimeout(150);
  await page.goBack();
};

test('Back closes the sheet, then the payment, then the invoice, and loses nothing', async ({
  page,
  site,
}) => {
  await openShop(page, site);
  await pay(page);
  await button(page, 'اكتب المبلغ أو صحّحه').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await back(page);
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(paying(page)).toBeVisible();
  await back(page);
  await expect(page.getByRole('region', { name: 'الفاتورة' })).toContainText('$6.65');
  if (isPhone(page)) {
    await back(page);
    await expect(button(page, /^الفاتورة \(4\)/)).toBeVisible();
  }
  await expect(tile(page, 'حليب')).toContainText('1 بالفاتورة');
});

test('Back goes on closing after a reload and after the lock', async ({ page, site }) => {
  await openShop(page, site);
  await pay(page);
  await page.reload();
  await signIn(page);
  await expect(paying(page)).toBeVisible();
  await page.getByTitle('قفّل الشاشة').click();
  await signIn(page);
  await expect(paying(page)).toBeVisible();
  await back(page);
  await expect(button(page, 'قبض')).toBeVisible();
});

test('Forward does not bring a finished payment back', async ({ page, site }) => {
  await openShop(page, site);
  await pay(page);
  await button(page, 'تمّت البيعة').click();
  await expect(page.getByRole('heading', { name: 'تمّت البيعة' })).toBeVisible();
  await back(page);
  await expect(page.getByRole('heading', { name: 'تمّت البيعة' })).toBeHidden();
  await expect(shelf(page)).toBeVisible();
  await page.evaluate(() => history.forward());
  await page.waitForTimeout(300);
  await expect(paying(page)).toBeHidden();
  await expect(shelf(page)).toBeVisible();
  await expect.poll(() => site.events().filter((e) => e.type === 'sold')).toHaveLength(1);
});

test('Back goes to the selling screen from any other screen, whatever was opened before it', async ({
  page,
  site,
}) => {
  await openShop(page, site);
  await tile(page, 'كولا').click();
  for (const name of ['بضاعة', 'تقارير', 'الدفتر']) await goTo(page, name);
  await button(page, 'زبون جديد').click();
  await back(page);
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'الدفتر' })).toBeVisible();
  await back(page);
  await expect(shelf(page)).toBeVisible();
  await expect(tile(page, 'كولا')).toContainText('1 بالفاتورة');
  expect(page.url()).toBe(site.url);
});

test('Back goes to the selling screen from a screen that was opened by its address', async ({
  page,
  site,
}) => {
  await openShop(page, site);
  await page.goto(`${site.url}stock`);
  await signIn(page);
  await expect(page.getByRole('heading', { level: 1, name: 'بضاعة' })).toBeVisible();
  await back(page);
  await expect(shelf(page)).toBeVisible();
  expect(page.url()).toBe(site.url);
});

test('an invoice outlives the app being closed, and is gone once it is sold', async ({
  page,
  site,
  context,
}) => {
  await openShop(page, site);
  await fill(page);
  await page.close();
  const again = await context.newPage();
  await again.goto(site.url);
  await signIn(again);
  await expect(tile(again, 'خبز عربي')).toContainText('2 بالفاتورة');
  await openInvoice(again);
  await button(again, 'قبض').click();
  await button(again, 'تمّت البيعة').click();
  await expect(again.getByRole('heading', { name: 'تمّت البيعة' })).toBeVisible();
  await again.close();
  const last = await context.newPage();
  await last.goto(site.url);
  await signIn(last);
  await expect(tile(last, 'خبز عربي')).toBeVisible();
  await expect(last.getByText(/بالفاتورة$/)).toHaveCount(0);
});

test('two fast Backs close the sheet and the payment, and stay in the till', async ({ page, site }) => {
  await openShop(page, site);
  await pay(page);
  await button(page, 'اكتب المبلغ أو صحّحه').click();
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.evaluate(() => {
    history.back();
    history.back();
  });
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(paying(page)).toBeHidden();
  await expect(tile(page, 'حليب')).toContainText('1 بالفاتورة');
});

test('Back and Forward after the lock never open the screen of the person before', async ({ page, site }) => {
  await openShop(page, site);
  await goTo(page, 'تقارير');
  await page.getByTitle('قفّل الشاشة').click();
  await signIn(page, RANA.name);
  const reports = page.getByRole('heading', { level: 1, name: 'تقارير' });
  await expect(shelf(page)).toBeVisible();
  await back(page);
  await page.evaluate(() => history.forward());
  await page.waitForTimeout(300);
  await expect(reports).toBeHidden();
  await expect(shelf(page)).toBeVisible();
});

test('a second tab that is selling gets the invoice of the first when that is closed', async ({
  page,
  site,
  context,
}) => {
  await openShop(page, site);
  await fill(page);
  const second = await context.newPage();
  await second.goto(site.url);
  await signIn(second);
  await expect(second.getByText(/بالفاتورة$/)).toHaveCount(0);
  await page.close();
  await expect(tile(second, 'خبز عربي')).toContainText('2 بالفاتورة');
  await tile(second, 'كولا').click();
  await expect(tile(second, 'خبز عربي')).toContainText('2 بالفاتورة');
});

test('an invoice that a copy of the tab sold is not sold again', async ({ page, site }) => {
  await openShop(page, site);
  await pay(page);
  const opened = page.waitForEvent('popup');
  await page.evaluate(() => void window.open(location.href)); // takes the invoice along, as a doubled tab does
  const copy = await opened;
  await signIn(copy);
  await expect(paying(copy)).toBeVisible();
  await button(page, 'تمّت البيعة').click();
  await expect.poll(() => site.events().filter((e) => e.type === 'sold')).toHaveLength(1);
  await copy.waitForTimeout(500); // it hears of the sale from the other tab
  await button(copy, 'تمّت البيعة').click();
  await expect(copy.getByRole('heading', { name: 'تمّت البيعة' })).toBeVisible();
  await copy.waitForTimeout(500);
  expect(site.events().filter((e) => e.type === 'sold')).toHaveLength(1);
});

test('a scan on the PIN screen is not a wrong PIN', async ({ page, site }) => {
  await enroll(page, site);
  await button(page, '1').focus();
  for (let i = 0; i < 3; i++) {
    await scan(page, barcodeOf(8));
    await expect(page.getByText('هيدا barcode')).toBeVisible();
    await expect(button(page, '1')).not.toHaveAttribute('aria-disabled');
  }
  expect(await page.evaluate(() => localStorage.getItem('mahalli-pin-tries'))).toBeNull();
  await pin(page, '9999');
  await expect(page.getByText('الرقم غلط، جرّب مرة تانية')).toBeVisible();
  await page.keyboard.type('1234'); // a keyboard still works
  await expect(shelf(page)).toBeVisible({ timeout: 15_000 });
});

test('the sheets for a debt, a name and a supplier refuse a scan as typing', async ({ page, site }) => {
  site.addDay();
  await openShop(page, site);
  const sheet = page.getByRole('dialog');
  const refuses = async (label: string, text: string) => {
    await sheet.getByLabel(label).fill(text);
    await scan(page, barcodeOf(8));
    await expect(sheet.getByText('هيدا barcode')).toBeVisible();
    await expect(sheet.getByLabel(label)).toHaveValue(text);
    await sheet.getByRole('button', { name: 'رجوع' }).click();
    await expect(sheet).toBeHidden();
  };
  await goTo(page, 'الدفتر');
  await button(page, 'زبون جديد').click();
  await refuses('الاسم', 'ست نهى');
  await page
    .getByRole('button', { name: /أبو حسن/ })
    .first()
    .click();
  await button(page, 'مبلغ تاني').click();
  await refuses('قديش دفع بالدولار؟', '2');
  await goTo(page, 'مصاريف');
  await button(page, 'فاتورة مورّد').click();
  await refuses('المبلغ بالدولار', '30');
});

test('1,000 items: the shelf is there right after the PIN', async ({ page, site }) => {
  const item = { cat: 'food' as const, price: 100, cost: 50, min: 0, barcode: '' };
  for (let i = 0; i < 1000; i++) {
    const own = { ...item, id: `x${i}`, name: `غرض ${i}` };
    site.server.add({ type: 'itemSaved', item: own, id: `x${i}`, at: 1, by: 'u-owner' });
  }
  await enroll(page, site);
  await page.waitForLoadState('networkidle');
  await pin(page, '123');
  const { check, shelf: drawn } = await page.evaluate(async () => {
    const { subtle } = crypto;
    const derive = subtle.deriveBits.bind(subtle);
    let checked = 0;
    subtle.deriveBits = (...how) => derive(...how).finally(() => (checked = performance.now()));
    const keys = [...document.querySelectorAll<HTMLButtonElement>('.mh-pad__key')];
    const from = performance.now();
    keys.find((k) => k.textContent === '4')?.click();
    while (!document.querySelector('.mh-tile')) await new Promise(requestAnimationFrame);
    await new Promise((shown) => requestAnimationFrame(() => setTimeout(shown)));
    return { check: checked - from, shelf: performance.now() - checked };
  });
  // working the PIN out is slow on purpose and is not the shelf's doing: both are told, the shelf is held to it
  const description = `PIN ${check.toFixed(0)} ms, then the shelf ${drawn.toFixed(0)} ms`;
  test.info().annotations.push({ type: 'measured', description });
  expect(drawn, description).toBeLessThan(300);
  await expect(page.locator('.mh-tile')).toHaveCount(1016);
});
