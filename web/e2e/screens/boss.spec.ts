import { readFile } from 'node:fs/promises';
import { expect, type Page } from '@playwright/test';
import { usd } from '../../src/domain/money.ts';
import { report, toCsv, type Period } from '../../src/domain/report.ts';
import { button, changePerson, check, fill, goTo, openInvoice, openShop, test } from './site.ts';

const kpi = (page: Page, label: string) =>
  page.locator('.mh-kpis > div', { has: page.getByText(label, { exact: true }) }).locator('dd');

test('the report is what domain/report adds up, for each period, also in the file', async ({
  page,
  site,
}) => {
  site.addDay(12);
  await openShop(page, site);
  await page.context().setOffline(true);
  await goTo(page, 'تقارير');
  const periods: [string, Period][] = [
    ['7 أيام', 'week'],
    ['الشهر', 'month'],
    ['اليوم', 'day'],
  ];
  for (const [name, period] of periods) {
    await button(page, name).click();
    const r = report(site.state(), period, Date.now());
    await expect(kpi(page, 'المبيعات')).toHaveText(usd(r.sales));
    await expect(kpi(page, 'الربح قبل المصاريف')).toHaveText(usd(r.profit));
    await expect(kpi(page, 'المصاريف')).toHaveText(usd(r.spent));
    await expect(kpi(page, 'عدد الفواتير')).toHaveText(String(r.count));
    await expect(page.getByRole('main')).toContainText(r.top[0]!.name);
    await check(page);
  }
  const download = page.waitForEvent('download');
  await button(page, 'نزّل Excel').click();
  const file = await readFile(await (await download).path(), 'utf8');
  const names = new Map(site.server.people.map((p) => [p.id, p.name]));
  const state = site.state();
  expect(file).toBe(toCsv(state, report(state, 'day', Date.now()), (id) => names.get(id) ?? ''));
});

test('a day without sales', async ({ page, site }) => {
  await openShop(page, site);
  await goTo(page, 'تقارير');
  await expect(kpi(page, 'المبيعات')).toHaveText(usd(0));
  await expect(page.getByText('ما انباع شي بعد')).toBeVisible();
  await check(page);
});

test('a new rate is for what comes: old invoices stay as they were, and it can be taken back', async ({
  page,
  site,
}) => {
  site.addDay(3);
  await openShop(page, site);
  await goTo(page, 'فواتير');
  await button(page, /فاتورة 1001/).click();
  const old = page.getByText(/^سعر الصرف: 89,500$/).first();
  await expect(old).toBeVisible();
  const lira = await page.locator('.invoice-lira').innerText();

  await goTo(page, 'إعدادات');
  await check(page);
  const box = page.getByLabel('قديش الدولار بالليرة');
  await box.fill('0');
  await button(page, 'احفظ السعر').click();
  await expect(page.getByText('السعر من 1 لـ 10,000,000')).toBeVisible();
  await page.context().setOffline(true);
  await box.fill('100000');
  await button(page, 'احفظ السعر').click();
  await expect(page.getByText(/صار الدولار/)).toBeVisible();
  await page.context().setOffline(false);
  await expect.poll(() => site.state().rate).toBe(100_000);

  await goTo(page, 'فواتير');
  await button(page, /فاتورة 1001/).click();
  await expect(page.locator('.invoice-lira')).toHaveText(lira);
  await expect(old).toBeVisible();
  expect(site.state().sales.every((s) => s.rate === 89_500)).toBe(true);
  await goTo(page, 'بيع');
  await fill(page);
  await openInvoice(page);
  await expect(page.getByRole('region', { name: 'الفاتورة' })).toContainText('665,000');

  await goTo(page, 'إعدادات');
  await box.fill('5');
  await button(page, 'احفظ السعر').click();
  await button(page, 'تراجع').click();
  await expect(box).toHaveValue('100000');
  await expect.poll(() => site.state().rate).toBe(100_000);
});

test('the options work at once, and the screen locks when the owner says', async ({ page, site }) => {
  await openShop(page, site);
  await goTo(page, 'إعدادات');
  const discount = page.getByRole('switch', { name: 'الكاشير بيقدر يعمل حسم' });
  await expect(discount).toBeChecked();
  await discount.click();
  await expect(discount).not.toBeChecked();
  await page.getByRole('switch', { name: 'اطبع وصل لكل بيعة' }).click();
  await expect
    .poll(() => site.state().options)
    .toEqual({ print: true, cashierDiscount: false, blindCount: true });
  await button(page, '15 دقيقة').click();
  expect(await page.evaluate(() => localStorage.getItem('mahalli-lock-minutes'))).toBe('15');
  await expect(page.getByRole('main')).toContainText('رنا');
});

test('a cashier does not reach a hidden screen by its address, by going back or after the owner', async ({
  page,
  site,
}) => {
  site.addDay();
  await openShop(page, site);
  for (const name of ['تقارير', 'إعدادات', 'مصاريف', 'بضاعة']) await goTo(page, name);
  await changePerson(page, 'رنا');
  const onlySells = async () => {
    await expect(page.getByRole('searchbox', { name: 'فتّش عن غرض' })).toBeVisible();
    await expect(page.getByText(/الربح|الكلفة|قديش الدولار|الموردين/)).toBeHidden();
  };
  await onlySells(); // the address is still that of the stock
  await page.goBack(); // to the selling screen, not to the ones the owner saw
  await onlySells();
  expect(page.url()).toBe(site.url);
  await expect(page.getByRole('navigation').getByRole('button')).toHaveCount(4);
  for (const path of ['reports', 'settings', 'stock', 'expenses', 'more']) {
    await page.evaluate((to) => {
      history.pushState(null, '', `/${to}`);
      dispatchEvent(new PopStateEvent('popstate'));
    }, path);
    await onlySells();
  }
});
