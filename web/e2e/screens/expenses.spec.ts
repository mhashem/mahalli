import { expect, type Page } from '@playwright/test';
import { cash, lbp, usd } from '../../src/domain/money.ts';
import { expected } from '../../src/domain/state.ts';
import { button, check, goTo, openShop, test } from './site.ts';

const main = (page: Page) => page.getByRole('main');
const short = 'ما في هالقدّ بالصندوق';

test.describe('the expenses', () => {
  test('an expense of today, also without internet, and one without an amount', async ({
    page,
    site,
    context,
  }) => {
    site.addDay(2);
    await openShop(page, site);
    await goTo(page, 'مصاريف');
    await check(page);
    await context.setOffline(true);
    await button(page, 'سجّل المصروف').click();
    await expect(page.getByText('اكتب المبلغ')).toBeVisible();
    await button(page, 'غيرو').click();
    await page.getByLabel('شو هوّي؟').fill('أكياس');
    await page.getByLabel('المبلغ بالدولار').fill('3.5');
    await button(page, 'سجّل المصروف').click();
    await expect(page.getByRole('region', { name: 'مصاريف اليوم' })).toContainText('$20.50');
    await expect(page.getByRole('region', { name: 'مصاريف اليوم' })).toContainText('أكياس');
    await expect(page.getByLabel('المبلغ بالدولار')).toHaveValue('');
    await context.setOffline(false);
    await expect.poll(() => site.state().spent.at(-1)).toMatchObject({ kind: 'أكياس', amount: 350 });
    await button(page, 'تراجع').click();
    await expect.poll(() => site.state().spent).toHaveLength(2);
  });

  test('an expense and a supplier in lira count in dollars and take lira out of the drawer', async ({
    page,
    site,
  }) => {
    await openShop(page, site);
    await goTo(page, 'مصاريف');
    await page.getByLabel('المبلغ بالليرة').fill('500000');
    await expect(main(page)).toContainText('= \u2066$5.59');
    await button(page, 'سجّل المصروف').click();
    const today = page.getByRole('region', { name: 'مصاريف اليوم' });
    await expect(today).toContainText('$5.59');
    await expect(today).toContainText('500,000');
    await button(page, 'فاتورة مورّد').click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('المورّد').fill('الفرن');
    await sheet.getByLabel('المبلغ بالدولار').fill('10');
    await sheet.getByRole('button', { name: 'وصلت فاتورة' }).click();
    await main(page).getByRole('button', { name: 'دفعناله' }).click();
    await sheet.getByLabel('المبلغ بالليرة').fill('985,000');
    await sheet.getByRole('button', { name: 'دفعناله' }).click();
    await expect(sheet.getByText('أكتر من اللي إلو')).toBeVisible();
    await check(page);
    await sheet.getByLabel('المبلغ بالليرة').fill('895,000');
    await sheet.getByRole('button', { name: 'دفعناله' }).click();
    await expect.poll(() => site.state().suppliers[0]?.owed).toBe(0);
    expect(site.state().spent).toMatchObject([{ amount: 559 }]);
    expect(expected(site.state().drawer)).toEqual({ u: 10_000, l: 3_000_000 - 500_000 - 895_000 });
  });

  test('a supplier brings a bill, gets a part and then the rest', async ({ page, site }) => {
    await openShop(page, site);
    await goTo(page, 'مصاريف');
    await expect(page.getByText('ما في موردين بعد')).toBeVisible();
    await button(page, 'فاتورة مورّد').click();
    const sheet = page.getByRole('dialog');
    await sheet.getByRole('button', { name: 'وصلت فاتورة' }).click();
    await expect(sheet.getByText('اكتب اسم المورّد')).toBeVisible();
    await sheet.getByLabel('المورّد').fill('الفرن');
    await sheet.getByLabel('المبلغ بالدولار').fill('100');
    await check(page);
    await sheet.getByRole('button', { name: 'وصلت فاتورة' }).click();
    const owed = () => site.state().suppliers[0]?.owed;
    await expect.poll(owed).toBe(10_000);
    await button(page, 'الفرن').click();
    await sheet.getByLabel('المبلغ بالدولار').fill('40');
    await expect(sheet.locator('.after')).toContainText('$60.00');
    await check(page);
    await sheet.getByLabel('المبلغ بالدولار').press('Enter'); // paying is what the sheet is for once something is owed
    await expect.poll(owed).toBe(6000);
    await main(page).getByRole('button', { name: 'دفعناله' }).click();
    await expect(sheet).toContainText(`دفعنا ${cash({ u: 4000, l: 0 })}`);
    expect(owed()).toBe(6000); // nothing is written before it was said how much
    await sheet.getByRole('button', { name: /^كلّن بالدولار/ }).click();
    await expect.poll(owed).toBe(0);
    await expect(button(page, 'خالص')).toBeDisabled();
    expect(site.state().drawer.outU).toBe(10_000);
    await check(page);
    await button(page, 'الفرن').click();
    await expect(sheet.getByRole('button', { name: 'دفعناله' })).toHaveCount(0);
    await sheet.getByLabel('المبلغ بالدولار').fill('7');
    await sheet.getByLabel('المبلغ بالدولار').press('Enter');
    await expect.poll(owed).toBe(700);
  });

  test('a supplier paid in some dollars and the lira asked for, or all in lira, is owed nothing', async ({
    page,
    site,
  }) => {
    site.server.add({ type: 'rateSet', rate: 89_700, id: 'r1', at: 1, by: 'u-owner' });
    for (const name of ['الفرن', 'الألبان'])
      site.server.add({ type: 'supplierBilled', name, amount: 1234, id: name, at: 2, by: 'u-owner' });
    await openShop(page, site);
    await goTo(page, 'مصاريف');
    await button(page, 'الفرن').click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('المبلغ بالدولار').fill('12');
    await expect(sheet.locator('.after')).toContainText(lbp(30_000));
    await sheet.getByLabel('المبلغ بالليرة').fill('30,000');
    await expect(sheet.getByText('هيك بيصير خالص')).toBeVisible();
    await sheet.getByRole('button', { name: 'دفعناله' }).click();
    const owed = () => site.state().suppliers.map((s) => s.owed);
    await expect.poll(owed).toEqual([0, 1234]);
    await button(page, 'الألبان').click();
    await sheet.getByRole('button', { name: `كلّن بالليرة: ${lbp(1_107_000)}` }).click();
    await expect.poll(owed).toEqual([0, 0]);
    expect(expected(site.state().drawer)).toEqual({ u: 10_000 - 1200, l: 3_000_000 - 30_000 - 1_107_000 });
  });

  test('what the drawer does not have is said before saving, and can be saved', async ({ page, site }) => {
    site.server.add({ type: 'supplierBilled', name: 'الفرن', amount: 50_000, id: 'b', at: 1, by: 'u-owner' });
    await openShop(page, site);
    await goTo(page, 'مصاريف');
    await page.getByLabel('المبلغ بالدولار').fill('100');
    await expect(page.getByText(short)).toHaveCount(0);
    await page.getByLabel('المبلغ بالدولار').fill('142');
    await expect(main(page)).toContainText(`${short}. ناقص ${usd(4200)}`);
    await check(page);
    await page.getByLabel('المبلغ بالدولار').fill('');
    await button(page, 'الفرن').click();
    const sheet = page.getByRole('dialog');
    await expect(sheet).toContainText(`ناقص ${usd(40_000)}`); // all of it in dollars, one tap
    await expect(sheet).toContainText(`ناقص ${lbp(44_750_000 - 3_000_000)}`);
    await sheet.getByLabel('المبلغ بالليرة').fill('4,000,000');
    await expect(sheet).toContainText(`ناقص ${lbp(1_000_000)}`);
    await check(page);
    await sheet.getByRole('button', { name: 'دفعناله' }).click();
    await expect.poll(() => expected(site.state().drawer).l).toBe(-1_000_000);
  });
});
