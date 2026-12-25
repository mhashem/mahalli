import { expect, type Page } from '@playwright/test';
import { invoiceLabel } from '../../src/domain/invoice.ts';
import { usd } from '../../src/domain/money.ts';
import { report } from '../../src/domain/report.ts';
import { invoiceCode } from '../../src/till/receipt/barcode.ts';
import {
  backToList,
  button,
  check,
  enroll,
  goTo,
  openInvoice,
  openShop,
  signIn,
  test,
  tile,
  TOKEN_2,
} from './site.ts';

const row = (page: Page, no: number | string) => button(page, new RegExp(`فاتورة ${no}`));

test('a debt sale that is refunded gives back the debt, the goods and the report, and can be undone', async ({
  page,
  site,
}) => {
  site.addDay();
  const before = site.state();
  const sale = before.sales.find((s) => s.pay === 'debt')!;
  await openShop(page, site, 'رنا');
  await goTo(page, 'فواتير');
  await check(page);
  await row(page, sale.no).click();
  await button(page, 'رجّع البيعة').click();
  await expect(button(page, 'مرتجعة')).toBeDisabled();
  await expect(page.getByText('نزلت عن دفتر أبو حسن')).toBeVisible();
  await check(page);

  await expect.poll(() => site.state().sales.find((s) => s.no === sale.no)?.refunded).toBe(true);
  const after = site.state();
  const debt = (s: typeof after) => s.customers.find((c) => c.id === sale.customerId)!.balance;
  expect(debt(after)).toBe(debt(before) - sale.total);
  for (const line of sale.lines) {
    const left = (s: typeof after) => s.items.find((i) => i.id === line.itemId)!.stock!;
    expect(left(after)).toBe(left(before) + line.qty);
  }
  const sales = (s: typeof after) => report(s, 'day', Date.now()).sales;
  expect(sales(after)).toBe(sales(before) - sale.total);

  await button(page, 'تراجع').click();
  await expect(button(page, 'رجّع البيعة')).toBeEnabled();
  await expect.poll(() => site.state().sales).toEqual(before.sales);
});

test('a debt that was paid and is then refunded is credit, and the next debt takes it down', async ({
  page,
  site,
}) => {
  site.addDay();
  const sale = site.state().sales.find((s) => s.pay === 'debt' && s.customerId === 'c1')!;
  const debt = () => site.state().customers.find((c) => c.id === 'c1')!.balance;
  const paid = { type: 'debtPaid', customerId: 'c1', amount: debt() } as const;
  site.server.add({ ...paid, id: 'paid', at: Date.now(), by: 'u-owner' });
  const credit = new RegExp(`إلو عنّا .*\\${usd(sale.total).slice(1, -1)}`);
  await openShop(page, site);
  await goTo(page, 'فواتير');
  await row(page, sale.no).click();
  await button(page, 'رجّع البيعة').click();
  await expect(page.getByText(/صار إلو .* عنّا، منحسمها من المرة الجاي/)).toContainText(usd(sale.total));
  await expect.poll(debt).toBe(-sale.total);

  await goTo(page, 'الدفتر');
  const inList = page.getByRole('main').getByRole('button', { name: /^أبو حسن/ });
  await expect(inList).toContainText(credit);
  await inList.click();
  const side = page.getByRole('region', { name: 'الزبون' });
  await expect(side).toContainText(credit);
  await expect(side).not.toContainText('قديش دفع؟');
  await check(page);

  await goTo(page, 'بيع');
  await tile(page, 'مي 1.5 ليتر').click();
  await openInvoice(page);
  await button(page, 'قبض').click();
  await button(page, 'عالدفتر').click();
  const inSheet = page.getByRole('dialog').getByRole('button', { name: /^أبو حسن/ });
  await expect(inSheet).toContainText(credit);
  await inSheet.click();
  await expect(page.getByText(/أبو حسن بعد إلو عنّا/)).toContainText(usd(sale.total - 50));
  await check(page);
});

test('a refund without internet counts at once and goes out later', async ({ page, site, context }) => {
  site.addDay(3);
  await openShop(page, site);
  await context.setOffline(true);
  await goTo(page, 'فواتير');
  await row(page, 1001).click();
  await button(page, 'رجّع البيعة').click();
  await expect(button(page, 'مرتجعة')).toBeVisible();
  await expect(button(page, /بلا إنترنت \(1 ناطر\)/)).toBeVisible();
  await context.setOffline(false);
  await expect.poll(() => site.state().sales[0]?.refunded).toBe(true);
});

test('an invoice is found by its number or by the code on its receipt, and printed again', async ({
  page,
  site,
}) => {
  await page.addInitScript(() => {
    window.print = () => void document.body.setAttribute('data-printed', '1');
  });
  site.addDay();
  await openShop(page, site);
  await goTo(page, 'فواتير');
  const box = page.getByRole('searchbox', { name: 'رقم الفاتورة' });
  await box.fill('7777');
  await expect(page.getByText('ما في فاتورة بهالرقم')).toBeVisible();
  await check(page);
  await box.fill('١٠٠٢');
  await expect(row(page, 1002)).toBeVisible();
  await expect(row(page, 1003)).toBeHidden();
  await box.fill('');
  await page.keyboard.type(invoiceCode(1004));
  await page.keyboard.press('Enter');
  await expect(page.getByRole('heading', { name: 'فاتورة 1004' })).toBeVisible();
  await button(page, 'اطبع مرة تانية').click();
  await expect(page.locator('body')).toHaveAttribute('data-printed', '1');
  const sale = site.state().sales.find((s) => s.no === 1004)!;
  await expect(page.locator('.receipt')).toContainText(usd(sale.total));
  await backToList(page);
  await expect(box).toHaveValue('');
  await box.focus();
  await page.keyboard.type(invoiceCode(9999));
  await page.keyboard.press('Enter');
  await expect(page.getByText('ما في فاتورة رقمها 9999')).toBeVisible();
});

test('a shop without sales says where they will be', async ({ page, site }) => {
  await openShop(page, site);
  await goTo(page, 'فواتير');
  await expect(page.getByText('ما في فواتير بعد')).toBeVisible();
  await check(page);
});

test('two tills that were offline at the same time give receipts that open their own sale', async ({
  page,
  site,
  browser,
}) => {
  site.server.enroll(TOKEN_2);
  const other = await browser.newContext({ viewport: page.viewportSize() });
  const second = await other.newPage();
  await openShop(page, site);
  await enroll(second, site, TOKEN_2);
  await signIn(second, 'رنا');
  const tills = [
    { at: page, item: 'كولا', no: 1_001_001 },
    { at: second, item: 'توست', no: 2_001_001 },
  ];
  for (const { at } of tills) await at.context().setOffline(true);
  for (const { at, item, no } of tills) {
    await tile(at, item).click();
    await openInvoice(at);
    await button(at, 'قبض').click();
    await button(at, 'تمّت البيعة').click();
    await expect(at.locator('.receipt')).toContainText(`فاتورة ${invoiceLabel(no)}`);
    await button(at, 'زبون جديد').click();
  }
  for (const { at } of tills) await at.context().setOffline(false);
  await expect.poll(() => site.state().sales.length).toBe(2);
  await page.reload(); // asks for what the other till sent
  await signIn(page);
  await goTo(page, 'فواتير');
  const box = page.getByRole('searchbox', { name: 'رقم الفاتورة' });
  for (const { item, no } of tills) {
    await expect(row(page, invoiceLabel(no))).toBeVisible();
    await page.keyboard.type(invoiceCode(no));
    await page.keyboard.press('Enter');
    const side = page.getByRole('region', { name: 'الفاتورة' });
    await expect(side.getByRole('heading', { name: `فاتورة ${invoiceLabel(no)}` })).toBeVisible();
    await expect(side).toContainText(item);
    await backToList(page);
  }
  await box.fill('2-10');
  await expect(row(page, invoiceLabel(2_001_001))).toBeVisible();
  await expect(row(page, invoiceLabel(1_001_001))).toBeHidden();
  await box.fill('١٠٠١'); // a phone's number keys have no dash
  await expect(row(page, invoiceLabel(1_001_001))).toBeVisible();
  await other.close();
});
