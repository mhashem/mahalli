import { expect, type Page } from '@playwright/test';
import { barcodeOf } from '../../test/screens/shop.ts';
import { backToList, button, check, goTo, isPhone, openShop, test, tile } from './site.ts';

const row = (page: Page, name: string) =>
  page.getByRole('main').getByRole('button', { name: new RegExp(`^${name}`) });
const field = (page: Page, name: string) => page.getByLabel(name, { exact: true });
const item = (site: { state: () => { items: { id: string }[] } }, id: string) =>
  site.state().items.find((i) => i.id === id);

test('a price is changed, goods arrive and are counted, and each can be taken back', async ({
  page,
  site,
}) => {
  await openShop(page, site);
  await goTo(page, 'بضاعة');
  await check(page);
  await row(page, 'خبز عربي').click();
  await check(page);
  await field(page, 'سعر البيع بالدولار').fill('0.80');
  await button(page, 'احفظ').click();
  await expect.poll(() => item(site, 'bread')).toMatchObject({ price: 80, stock: 46 });
  await button(page, '+12').click();
  await expect(field(page, 'الباقي (جرد)')).toHaveValue('58');
  await button(page, 'تراجع').click();
  await expect(field(page, 'الباقي (جرد)')).toHaveValue('46');
  await button(page, 'رقم تاني').click();
  await page.getByRole('dialog').getByLabel('كم وحدة وصلت؟').fill('100');
  await check(page);
  await page.getByRole('dialog').getByRole('button', { name: 'زيدهن' }).click();
  await expect.poll(() => item(site, 'bread')).toMatchObject({ stock: 146 });
  await field(page, 'الباقي (جرد)').fill('140');
  await field(page, 'الكلفة بالدولار').fill('0.65');
  await button(page, 'احفظ').click();
  await expect.poll(() => item(site, 'bread')).toMatchObject({ stock: 140, cost: 65 });
  await button(page, 'تراجع').click(); // both of them
  await expect.poll(() => item(site, 'bread')).toMatchObject({ stock: 146, cost: 60, price: 80 });
});

test('a new item without internet; what is wrong is said at its box', async ({ page, site, context }) => {
  await openShop(page, site);
  await context.setOffline(true);
  await goTo(page, 'بضاعة');
  await button(page, 'غرض جديد').click();
  await button(page, 'احفظ').click();
  await expect(page.getByText('اكتب الاسم')).toBeVisible();
  await field(page, 'الاسم').fill('شوكولا');
  await field(page, 'سعر البيع بالدولار').fill('1000000.01');
  await expect(page.getByText('المبلغ أكبر من اللازم')).toBeVisible();
  await field(page, 'barcode').fill(barcodeOf(8));
  await button(page, 'احفظ').click();
  await expect(page.getByText('هالـ barcode لـ «كولا»')).toBeVisible();
  await check(page);
  await field(page, 'barcode').fill('');
  await field(page, 'سعر البيع بالدولار').fill('١.٢٥');
  await button(page, 'احفظ').click();
  await expect(page.getByText('انحفظ')).toBeVisible();
  await context.setOffline(false);
  await expect
    .poll(() => site.state().items.at(-1))
    .toMatchObject({ name: 'شوكولا', price: 125, stock: null });
  await goTo(page, 'بيع');
  await expect(tile(page, 'شوكولا')).toBeVisible();
});

test('finds by scanner, shows what runs low, and an unknown code starts a new item', async ({
  page,
  site,
}) => {
  await openShop(page, site);
  await goTo(page, 'بضاعة');
  await button(page, 'قرّب يخلص (2)').click();
  await expect(row(page, 'محارم')).toBeVisible();
  await expect(row(page, 'خبز عربي')).toBeHidden();
  await button(page, 'قرّب يخلص (2)').click();
  await page.getByRole('searchbox').fill('ما حدا');
  await expect(page.getByText('ما في غرض بهالاسم')).toBeVisible();
  await page.getByRole('searchbox').fill('');
  await page.keyboard.type(barcodeOf(3));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'حليب 1 ليتر' })).toBeVisible();
  await backToList(page);
  await page.keyboard.type('5289999999999');
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'غرض جديد' })).toBeVisible();
  await expect(field(page, 'barcode')).toHaveValue('5289999999999');
});

test('an item is taken off the shelf and put back', async ({ page, site }) => {
  await openShop(page, site);
  await goTo(page, 'بضاعة');
  await row(page, 'كولا').click();
  await button(page, 'شيل الغرض').click();
  await expect(row(page, 'كولا')).toBeHidden();
  await button(page, 'تراجع').click();
  await expect(row(page, 'كولا')).toBeVisible();
  await expect.poll(() => item(site, 'cola')).toMatchObject({ stock: 38 });
});

const paste = (page: Page, text: string) =>
  page.getByLabel('لزّق هون').evaluate((box, pasted) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', pasted);
    box.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, text);

test('500 pasted items: shows what it understood and what it could not read, and then saves', async ({
  page,
  site,
}) => {
  const rows = Array.from({ length: 500 }, (_, i) => `غرض رقم ${i + 1}\t${(i % 9) + 1}.25\t${i % 40}\t`);
  rows[99] = 'مشروبات\t\t\t';
  rows[199] = 'غرض غلط\tبكرا\t3\t';
  await openShop(page, site);
  await goTo(page, 'بضاعة');
  await button(page, 'من Excel').click();
  await check(page);
  const before = site.events().length;
  await paste(page, ['الاسم\tالسعر\tالكمية\t', ...rows].join('\n'));
  await expect(page.getByText('498 غرض جديد')).toBeVisible();
  const unread = page.getByRole('region', { name: 'ما قدرنا نقراهن (2)' });
  await expect(unread).toContainText('السطر 101');
  await expect(unread).toContainText('مشروبات');
  await expect(unread).toContainText('السطر 201');
  await check(page);
  expect(site.events()).toHaveLength(before);
  await button(page, 'احفظ 498 غرض').click();
  await expect(page.getByText('انحفظ 498 غرض')).toBeVisible();
  await expect(page.getByRole('searchbox')).toBeVisible();
  await expect.poll(() => site.state().items.length, { timeout: 15_000 }).toBe(16 + 498);
  expect(site.state().items.at(-1)).toMatchObject({ name: 'غرض رقم 500', price: 525, stock: 19 });
});

test('a sheet in lira: the columns can be put right, and all of it can be taken back', async ({
  page,
  site,
}) => {
  await openShop(page, site);
  const before = site.state().items;
  await goTo(page, 'بضاعة');
  await button(page, 'من Excel').click();
  await page.getByLabel('لزّق هون').fill('كولا;179.000;٥٠\nشوكولا;89.500;12');
  await button(page, 'شوف شو فهمنا').click();
  await expect(page.getByLabel('العمود 2')).toHaveValue('priceL');
  await page.getByLabel('العمود 3').selectOption({ label: 'ما بدنا ياه' });
  await expect(page.getByText('1 غرض جديد')).toBeVisible();
  await expect(page.getByText('1 بيتغيّر')).toBeVisible();
  await check(page);
  await button(page, 'احفظ 2 غرض').click();
  await expect
    .poll(() => site.state().items.at(-1))
    .toMatchObject({ name: 'شوكولا', price: 100, stock: null });
  expect(item(site, 'cola')).toMatchObject({ price: 200, stock: 38 });
  await button(page, 'تراجع').click();
  await expect.poll(() => site.state().items).toEqual(before);
});

test('a file is read, one of Excel itself says what to do, and one with nothing in it too', async ({
  page,
  site,
}) => {
  await openShop(page, site);
  await goTo(page, 'بضاعة');
  await button(page, 'من Excel').click();
  const choose = (name: string, buffer: Buffer) =>
    page.locator('input[type=file]').setInputFiles({ name, mimeType: 'text/csv', buffer });
  await choose('a.xlsx', Buffer.from([0x50, 0x4b, 3, 4, 0]));
  await expect(page.getByText(/انسخ الخانات ولزّقها هون/)).toBeVisible();
  await choose('b.csv', Buffer.from('شي\nتاني'));
  await expect(page.getByText('ما لقينا أسماء مع أسعار')).toBeVisible();
  await check(page);
  await button(page, 'جرّب غيرها').click();
  // «خبز;1» in the Arabic of old Windows
  await choose('c.csv', Buffer.from([0xe3, 0xd5, 0xc7, 0xd5, 0xc9, 0x3b, 0x31]));
  await expect(page.getByText('1 غرض جديد')).toBeVisible();
  if (isPhone(page)) await expect(button(page, 'احفظ 1 غرض')).toBeInViewport();
});
