import { expect, type Locator, type Page } from '@playwright/test';
import { invoiceLabel } from '../../src/domain/invoice.ts';
import { change } from '../../src/domain/money.ts';
import { barcodeOf } from '../../test/screens/shop.ts';
import { button, check, fill, isPhone, openInvoice, openShop, signIn, test, tile } from './site.ts';

const scan = async (page: Page, code: string) => {
  await page.keyboard.type(code);
  await page.keyboard.press('Enter');
};
const pay = async (page: Page) => {
  await fill(page);
  await openInvoice(page);
  await button(page, 'قبض').click();
};

test('a cash sale is at most 3 taps from the items to the end', async ({ page, site }) => {
  await openShop(page, site);
  await fill(page);
  let taps = 0;
  const tap = async (name: string | RegExp) => {
    await button(page, name).click();
    taps++;
  };
  if (isPhone(page)) await tap(/^الفاتورة \(4\)/);
  await tap('قبض');
  await tap('تمّت البيعة');
  await expect(page.getByRole('heading', { name: 'تمّت البيعة' })).toBeVisible();
  expect(taps).toBeLessThanOrEqual(3);
  await expect.poll(() => site.state().sales.at(-1)).toMatchObject({ total: 665, paidU: 665, pay: 'usd' });
});

test('two quick taps on «قبض» do not finish the sale', async ({ page, site }) => {
  await openShop(page, site);
  await fill(page);
  await openInvoice(page);
  const box = (await button(page, 'قبض').boundingBox())!;
  await page.mouse.dblclick(box.x + box.width / 2, box.y + box.height / 2);
  await expect(button(page, 'تمّت البيعة')).toBeVisible();
  await page.waitForTimeout(200);
  await expect(page.getByRole('heading', { name: 'تمّت البيعة' })).toBeHidden();
});

test('a scanner adds an item from the search box, from a button and while paying', async ({ page, site }) => {
  await openShop(page, site);
  await scan(page, barcodeOf(0));
  await expect(tile(page, 'خبز عربي')).toContainText('1 بالفاتورة');
  await page.getByRole('searchbox').focus();
  await scan(page, barcodeOf(3));
  await expect(page.getByRole('searchbox')).toHaveValue('');
  await expect(tile(page, 'حليب')).toContainText('1 بالفاتورة');
  await button(page, 'barcode').focus();
  await scan(page, barcodeOf(3)); // its Enter must not press the button
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(tile(page, 'حليب')).toContainText('2 بالفاتورة');
  await openInvoice(page);
  await button(page, 'قبض').click();
  await scan(page, barcodeOf(8));
  await expect(page.getByRole('region', { name: 'الفاتورة' })).toContainText('كولا');
});

test('a scanner in an open sheet writes nothing into it', async ({ page, site }) => {
  await openShop(page, site);
  await scan(page, '5289999999999');
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('الاسم').fill('علكة');
  await sheet.getByLabel('سعر البيع بالدولار').fill('1.5');
  await scan(page, barcodeOf(8));
  await expect(sheet.getByText('هيدا barcode')).toBeVisible();
  await expect(sheet.getByLabel('سعر البيع بالدولار')).toHaveValue('1.5');
  await sheet.getByRole('button', { name: 'رجوع' }).click();
  await pay(page);
  await button(page, '$10').click();
  await button(page, 'اكتب المبلغ أو صحّحه').click();
  await scan(page, barcodeOf(8));
  await expect(sheet.getByText('هيدا barcode')).toBeVisible();
  await check(page);
  await sheet.getByRole('button', { name: 'تمام' }).click();
  await expect(page.locator('.pay__change')).toContainText('$10.00');
  await button(page, 'عالدفتر').click();
  await scan(page, barcodeOf(8));
  await expect(sheet.getByText('هيدا barcode')).toBeVisible();
  await expect(sheet.getByRole('searchbox')).toHaveValue('');
});

test('more taps on the last button make one sale and no complaint', async ({ page, site }) => {
  await openShop(page, site);
  await pay(page);
  const box = (await button(page, 'تمّت البيعة').boundingBox())!;
  for (let i = 0; i < 4; i++) await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(page.getByRole('heading', { name: 'تمّت البيعة' })).toBeVisible();
  await expect(page.getByText('الفاتورة فاضية')).toBeHidden();
  await expect.poll(() => site.events().filter((e) => e.type === 'sold')).toHaveLength(1);
});

test('a page that closed right after the sale was written does not sell it again', async ({ page, site }) => {
  await openShop(page, site);
  await pay(page);
  const invoice = await page.evaluate(() => sessionStorage.getItem('mahalli-invoice-b1') ?? '');
  await button(page, 'تمّت البيعة').click();
  await expect(page.getByRole('heading', { name: 'تمّت البيعة' })).toBeVisible();
  await page.evaluate((text) => sessionStorage.setItem('mahalli-invoice-b1', text), invoice);
  await page.reload();
  await signIn(page);
  await expect(page.getByRole('heading', { name: 'تمّت البيعة' })).toBeVisible();
});

test('an item that another till takes out of the shop leaves the invoice, with a word', async ({
  page,
  site,
}) => {
  await openShop(page, site);
  await pay(page);
  site.server.add({ type: 'itemRemoved', itemId: 'milk', id: 'gone', at: Date.now(), by: 'u-owner' });
  await button(page, /إنترنت/).click();
  await button(page, 'جرّب هلّق').click();
  await expect(page.getByText('في غرض انشال من البضاعة')).toBeAttached();
  await page.getByRole('dialog').getByRole('button', { name: 'رجوع' }).click();
  await expect(page.getByRole('region', { name: 'الفاتورة' })).toContainText('$4.75');
});

test('long names and big amounts are cut nowhere', async ({ page, site, context }) => {
  const name = 'شوكولا بالحليب مع البندق والكراميل المملّح من المعمل القديم بالضيعة كيس كبير للعيلة عرض خاص';
  const item = { id: 'long', name, cat: 'food' as const, price: 12_345_678, cost: 0, min: 0, barcode: '' };
  site.server.add({ type: 'itemSaved', item, id: 'l1', at: 1, by: 'u-owner' });
  const customer = 'أبو محمد حسن علي عبد الرحمن الحاج موسى من آخر الضيعة حد الجامع';
  site.server.add({
    type: 'customerSaved',
    customerId: 'cl',
    name: customer,
    id: 'l2',
    at: 1,
    by: 'u-owner',
  });
  await openShop(page, site);
  expect((await size(tile(page, name)))[1]).toBeLessThan(150);
  for (let i = 0; i < 16; i++) await page.locator('.mh-tile').nth(i).click();
  await openInvoice(page);
  if (isPhone(page)) await button(page, 'رجوع').click();
  await tile(page, name).click();
  await openInvoice(page);
  if (!isPhone(page)) await expect(page.locator('.mh-line').last()).toBeInViewport();
  const second = await context.newPage();
  await second.setViewportSize({ width: 1024, height: 600 });
  await second.goto(`${site.url}customer`);
  await expect(second.locator('.customer__usd')).toContainText('$123,4');
  const total = (await second.locator('.customer__usd bdi').boundingBox())!;
  expect(total.x).toBeGreaterThanOrEqual(0);
  expect(total.x + total.width).toBeLessThanOrEqual(1024 * 0.48);
  await page.bringToFront();
  await button(page, 'زبون عادي').click();
  await button(page, /أبو محمد/).click();
  await button(page, 'قبض').click();
  const debt = button(page, `عدفتر ${customer}`);
  expect((await size(debt))[1]).toBe(52);
  await debt.click();
  await expect(page.getByRole('heading', { name: 'تسجّلت عالدفتر' })).toBeVisible();
  await page.emulateMedia({ media: 'print' });
  await page.setViewportSize({ width: 302, height: 1000 }); // 80 mm
  const paper = await page.getByRole('article').evaluate((e) => [e.scrollWidth, e.clientWidth]);
  expect(paper[0]).toBeLessThanOrEqual(paper[1]!);
});

test('an unknown code offers to add the item, which is then in the invoice and in the shop', async ({
  page,
  site,
}) => {
  await openShop(page, site, 'رنا');
  await scan(page, '5289999999999');
  const sheet = page.getByRole('dialog', { name: 'غرض جديد' });
  await expect(sheet).toContainText('5289999999999');
  await expect(sheet.getByLabel('الكلفة بالدولار')).toBeHidden(); // a cashier
  await sheet.getByRole('button', { name: 'احفظ وزيده عالفاتورة' }).click();
  await expect(sheet.getByText('اكتب الاسم والسعر')).toBeVisible();
  await sheet.getByLabel('سعر البيع بالدولار').fill('1000000.01');
  await expect(sheet.getByText('المبلغ أكبر من اللازم')).toBeVisible();
  await check(page);
  await sheet.getByLabel('الاسم').fill('شوكولا');
  await sheet.getByLabel('سعر البيع بالدولار').fill('١.٢٥');
  await sheet.getByRole('button', { name: 'احفظ وزيده عالفاتورة' }).click();
  await expect(tile(page, 'شوكولا')).toContainText('1 بالفاتورة');
  await scan(page, '5289999999999');
  await expect(tile(page, 'شوكولا')).toContainText('2 بالفاتورة');
  await expect.poll(() => site.state().items.at(-1)).toMatchObject({ price: 125, barcode: '5289999999999' });
});

test('dollars and lira together, with the change that money.ts gives, in both currencies', async ({
  page,
  site,
}) => {
  await openShop(page, site);
  await pay(page);
  await expect(page.getByText(/595,000/)).toBeVisible();
  await button(page, '$5').click();
  await expect(page.getByText('بعد ناقص')).toBeVisible();
  await expect(button(page, 'تمّت البيعة')).toBeDisabled();
  await button(page, '500 ألف').click();
  const back = change(665, { u: 500, l: 500_000 }, 89_500);
  const shown = page.locator('.pay__change');
  await expect(shown).toContainText(`$${back.u / 100}`);
  await expect(shown).toContainText(back.l.toLocaleString('en-US'));
  await check(page);
  await button(page, 'تمّت البيعة').click();
  await expect(page.getByText(/^رجّعلو/)).toContainText(back.l.toLocaleString('en-US'));
  await check(page);
  const sale = { paidU: 500, paidL: 500_000, backU: back.u, backL: back.l };
  await expect.poll(() => site.state().sales.at(-1)).toMatchObject(sale);
});

test('an amount can be typed and put right, and one that is too big is refused with a word', async ({
  page,
  site,
}) => {
  await openShop(page, site);
  await pay(page);
  await button(page, '$50').click();
  await button(page, 'اكتب المبلغ أو صحّحه').click();
  const sheet = page.getByRole('dialog');
  await check(page);
  await page.keyboard.press('Backspace');
  await page.keyboard.press('Backspace');
  await page.keyboard.type('7.50');
  await sheet.getByRole('button', { name: 'ليرة' }).click();
  await page.keyboard.type('999999999999');
  await expect(sheet.getByText('هالمبلغ أكبر من اللازم')).toBeVisible();
  for (let i = 0; i < 12; i++) await page.keyboard.press('Backspace');
  await sheet.getByRole('button', { name: 'تمام' }).click();
  await expect(page.locator('.pay__change')).toContainText('$7.50');
  await button(page, 'تمّت البيعة').click();
  await expect.poll(() => site.state().sales.at(-1)).toMatchObject({ paidU: 750, paidL: 0 });
});

test('undo after a sale gives back stock, drawer and debt, and the invoice to put right', async ({
  page,
  site,
}) => {
  await openShop(page, site);
  const before = site.state();
  await pay(page);
  await button(page, '$10').click();
  await button(page, 'تمّت البيعة').click();
  await expect.poll(() => site.state().drawer).not.toEqual(before.drawer);
  await button(page, 'غلطت؟ تراجع عن البيعة').click();
  await expect.poll(() => site.state().drawer).toEqual(before.drawer);
  expect(site.state().items).toEqual(before.items);

  await button(page, 'قبض').click();
  await button(page, 'عالدفتر').click();
  await check(page);
  await button(page, /أبو حسن/).click();
  await expect(page.getByRole('heading', { name: 'تسجّلت عالدفتر' })).toBeVisible();
  await expect(page.getByText(/أبو حسن صار عليه/)).toContainText('$6.65');
  await expect.poll(() => site.state().customers[0]!.balance).toBe(665);
  await button(page, 'غلطت؟ تراجع عن البيعة').click();
  await expect.poll(() => site.state().customers).toEqual(before.customers);
  expect(site.state().items).toEqual(before.items);
});

test('a debt for a customer who is new', async ({ page, site }) => {
  await openShop(page, site);
  await pay(page);
  await button(page, 'عالدفتر').click();
  await page.getByRole('searchbox', { name: 'اسم الزبون' }).fill('ست نهى');
  await button(page, 'زيد «ست نهى»').click();
  await expect(page.getByText(/ست نهى صار عليه/)).toContainText('$6.65');
  await expect.poll(() => site.state().customers.at(-1)).toMatchObject({ name: 'ست نهى', balance: 665 });
});

test('an invoice waits aside while the next customer pays, and outlives a reload', async ({ page, site }) => {
  await openShop(page, site);
  await fill(page);
  await openInvoice(page);
  await button(page, 'علّقها').click();
  await tile(page, 'كولا').click();
  await openInvoice(page);
  await button(page, 'قبض').click();
  await button(page, 'بطاقة').click();
  await expect(page.getByRole('heading', { name: 'تمّت البيعة' })).toBeVisible();
  await page.reload();
  await signIn(page);
  await button(page, 'زبون جديد').click();
  await button(page, 'رجّع المعلّقة').click();
  await openInvoice(page);
  await expect(page.getByRole('region', { name: 'الفاتورة' })).toContainText('$6.65');
});

test('a cashier gives a discount only when the shop allows it', async ({ page, site }) => {
  const options = { print: false, cashierDiscount: false, blindCount: true };
  site.server.add({ type: 'optionsSet', options, id: 'o1', at: 1, by: 'u-owner' });
  await openShop(page, site, 'رنا');
  await fill(page);
  await openInvoice(page);
  await button(page, '10%').click();
  await expect(page.getByText('الحسم بدو صاحب المحل')).toBeVisible();
  await expect(button(page, '10%')).toHaveAttribute('aria-pressed', 'false');
});

test('the receipt is on the paper alone, and can be sent', async ({ page, site }) => {
  await page.addInitScript(() => {
    const seen = { printed: 0, shared: '' };
    window.print = () => void seen.printed++;
    navigator.share = (data) => Promise.resolve(void (seen.shared = data?.text ?? ''));
    Object.assign(window, { seen });
  });
  const seen = () =>
    page.evaluate(() => (window as unknown as { seen: { printed: number; shared: string } }).seen);
  await openShop(page, site);
  await pay(page);
  await button(page, '$10').click();
  await button(page, 'تمّت البيعة').click();
  await button(page, 'اطبع الوصل').click();
  await button(page, 'ابعته للزبون').click();
  expect(await seen()).toMatchObject({
    printed: 1,
    shared: expect.stringContaining(`فاتورة ${invoiceLabel(1_001_001)}`),
  });
  await page.emulateMedia({ media: 'print' });
  await expect(page.locator('#root')).toBeHidden();
  const paper = page.getByRole('article');
  for (const text of [
    `فاتورة ${invoiceLabel(1_001_001)}`,
    'خبز عربي × 2',
    '$6.65',
    '595,000',
    '$10.00',
    '31,000',
    '89,500',
  ])
    await expect(paper).toContainText(text);
});

test('the customer sees the items, the total and the change on the second screen', async ({
  page,
  site,
  context,
}) => {
  await openShop(page, site);
  await tile(page, 'كولا').click();
  const second = await context.newPage();
  await second.setViewportSize({ width: 1024, height: 600 });
  await second.goto(`${site.url}customer`);
  await expect(second.getByText('كولا × 1')).toBeVisible(); // it asks for what was there before it opened
  await check(second);
  await openInvoice(page);
  await button(page, 'قبض').click();
  await button(page, '$1').click();
  await button(page, 'تمّت البيعة').click();
  await expect(second.getByText('رجّعنالك')).toContainText('9,000');
  await button(page, 'زبون جديد').click();
  await expect(second.getByRole('heading', { name: 'أهلا وسهلا فيك' })).toBeVisible();
  await check(second);
});

const size = async (at: Locator) => {
  const box = (await at.boundingBox())!;
  return [Math.round(box.width), Math.round(box.height)];
};
test('every step is accessible and in Arabic, and measures what the design draws', async ({ page, site }) => {
  await openShop(page, site);
  await check(page);
  await fill(page);
  await check(page);
  expect((await size(page.locator('header')))[1]).toBe(68);
  expect((await size(tile(page, 'كولا')))[1]).toBe(124);
  if (isPhone(page)) expect((await size(button(page, /^الفاتورة \(/)))[1]).toBe(64);
  else {
    expect((await size(page.getByRole('navigation')))[0]).toBe(108);
    expect((await size(page.getByRole('region', { name: 'الفاتورة' })))[0]).toBe(392);
  }
  await openInvoice(page);
  await check(page);
  expect((await size(button(page, 'قبض')))[1]).toBe(68);
  await button(page, 'زبون عادي').click();
  await check(page);
});

test('1,000 items: a tap shows within a frame or two', async ({ page, site }) => {
  for (let i = 0; i < 1000; i++) {
    const item = {
      id: `x${i}`,
      name: `غرض ${i}`,
      cat: 'food' as const,
      price: 100,
      cost: 50,
      min: 0,
      barcode: '',
    };
    site.server.add({ type: 'itemSaved', item, id: `x${i}`, at: 1, by: 'u-owner' });
  }
  await openShop(page, site);
  await expect(page.locator('.mh-tile')).toHaveCount(1016);
  const times = await page.evaluate(async () => {
    const all: number[] = [];
    const bread = document.querySelector<HTMLButtonElement>('.mh-tile');
    for (let i = 0; i < 15; i++) {
      const from = performance.now();
      bread?.click();
      await new Promise((drawn) => requestAnimationFrame(() => setTimeout(drawn)));
      all.push(performance.now() - from);
    }
    return all.toSorted((a, b) => a - b);
  });
  test.info().annotations.push({ type: 'measured', description: `${times[7]?.toFixed(1)} ms` });
  await expect(tile(page, 'خبز عربي')).toContainText('15 بالفاتورة');
  expect(times[7]).toBeLessThan(100);
});
