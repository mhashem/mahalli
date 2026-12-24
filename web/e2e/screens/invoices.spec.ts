import { expect, type Page } from '@playwright/test';
import { usd } from '../../src/domain/money.ts';
import { report } from '../../src/domain/report.ts';
import { invoiceCode } from '../../src/till/receipt/barcode.ts';
import { backToList, button, check, goTo, openShop, test } from './site.ts';

const row = (page: Page, no: number) => button(page, new RegExp(`فاتورة ${no}`));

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
  await expect(box).toHaveValue('');
  await button(page, 'اطبع مرة تانية').click();
  await expect(page.locator('body')).toHaveAttribute('data-printed', '1');
  const sale = site.state().sales.find((s) => s.no === 1004)!;
  await expect(page.locator('.receipt')).toContainText(usd(sale.total));
  await backToList(page);
  await page.getByRole('searchbox').focus();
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
