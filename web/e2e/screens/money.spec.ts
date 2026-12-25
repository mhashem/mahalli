import { expect, type Page } from '@playwright/test';
import { cash, lbp, toLira, usd } from '../../src/domain/money.ts';
import { pay } from '../../src/domain/payment.ts';
import { expected, type State } from '../../src/domain/state.ts';
import { RANA } from '../../test/till/shop.ts';
import { backToList, button, changePerson, check, goTo, isPhone, openShop, test } from './site.ts';

const main = (page: Page) => page.getByRole('main');
const short = 'ما في هالقدّ بالصندوق';
const debtOf = (s: State, id: string) => s.customers.find((c) => c.id === id)?.balance;

test.describe('the debts', () => {
  test('a customer pays by a key, by an amount and all of it, and never more than the debt', async ({
    page,
    site,
  }) => {
    site.addDay(20);
    const owed = debtOf(site.state(), 'c1')!;
    expect(owed).toBeGreaterThan(1000);
    await openShop(page, site, 'رنا');
    await goTo(page, 'الدفتر');
    await check(page);
    await main(page)
      .getByRole('button', { name: /^أبو حسن/ })
      .click();
    await check(page);
    await button(page, '$5').click();
    await expect.poll(() => debtOf(site.state(), 'c1')).toBe(owed - 500);
    await button(page, 'تراجع').click();
    await expect.poll(() => debtOf(site.state(), 'c1')).toBe(owed);
    await button(page, 'مبلغ تاني').click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('قديش دفع بالدولار؟').fill('1000');
    await expect(sheet.getByText('أكتر من اللي عليه')).toBeVisible();
    await check(page);
    await sheet.getByLabel('قديش دفع بالدولار؟').fill('2.50');
    await sheet.getByRole('button', { name: 'سجّل الدفعة' }).click();
    await expect.poll(() => debtOf(site.state(), 'c1')).toBe(owed - 250);
    await button(page, 'كلّن').click();
    await expect.poll(() => debtOf(site.state(), 'c1')).toBe(0);
    await expect(button(page, 'كلّن')).toBeDisabled();
    expect(site.state().drawer.debtsU).toBe(owed + 200);
  });

  test('a payment in lira by one key, and in notes of both with something to give back', async ({
    page,
    site,
  }) => {
    site.addDay(20);
    const owed = debtOf(site.state(), 'c1')!;
    const inLira = toLira(owed, site.state().rate);
    const before = expected(site.state().drawer);
    await openShop(page, site, 'رنا');
    await goTo(page, 'الدفتر');
    await main(page)
      .getByRole('button', { name: /^أبو حسن/ })
      .click();
    await expect(page.locator('.debts__balance')).toContainText(lbp(inLira));
    await button(page, /^كلّن بالليرة/).click();
    await expect.poll(() => debtOf(site.state(), 'c1')).toBe(0);
    expect(expected(site.state().drawer)).toEqual({ u: before.u, l: before.l + inLira });
    await button(page, 'تراجع').click();
    await expect.poll(() => debtOf(site.state(), 'c1')).toBe(owed);

    await button(page, 'مبلغ تاني').click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('قديش دفع بالليرة؟').fill('895,000');
    await expect(sheet).toContainText('= \u2066$10.00');
    await expect(sheet).toContainText('بيبقى عليه');
    await check(page);
    await sheet.getByLabel('قديش دفع بالدولار؟').fill(String(owed / 100));
    const { notes } = pay(owed, { u: owed, l: 895_000 }, site.state().rate);
    const back = cash({ u: notes.backU, l: notes.backL });
    await expect(sheet.getByText('رجّعلو')).toContainText(back);
    await check(page);
    await sheet.getByRole('button', { name: 'سجّل الدفعة' }).click();
    await expect(page.getByText(`رجّعلو ${back}`)).toBeVisible();
    await expect.poll(() => debtOf(site.state(), 'c1')).toBe(0);
    const last = site.events().findLast((e) => e.type === 'debtPaid');
    expect(last).toMatchObject({ amount: owed, notes });
  });

  test('some dollars and the lira that the sheet asks for leave nothing, and the move says which notes', async ({
    page,
    site,
  }) => {
    const owed = { amount: 1234, owedU: 1234, owedL: 0, rate: 89_700 };
    site.server.add({ type: 'rateSet', rate: 89_700, id: 'r1', at: 1, by: 'u-owner' });
    site.server.add({ type: 'debtBefore', customerId: 'c1', ...owed, id: 'd1', at: 2, by: 'u-owner' });
    await openShop(page, site);
    await goTo(page, 'الدفتر');
    await main(page)
      .getByRole('button', { name: /^أبو حسن/ })
      .click();
    await button(page, 'مبلغ تاني').click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('قديش دفع بالدولار؟').fill('12');
    await expect(sheet.getByText('بيبقى عليه')).toBeVisible();
    await expect(sheet).toContainText(lbp(30_000));
    await expect(sheet.getByText('المجموع')).toHaveCount(0);
    await sheet.getByLabel('قديش دفع بالليرة؟').fill('5000');
    await expect(sheet).toContainText(lbp(25_000));
    await sheet.getByLabel('قديش دفع بالليرة؟').fill('30000');
    await expect(sheet.getByText('هيك بيصير خالص')).toBeVisible();
    await expect(sheet.getByText('المجموع')).toBeVisible();
    await expect(sheet).toContainText('$12.33');
    await check(page);
    await sheet.getByRole('button', { name: 'سجّل الدفعة' }).click();
    await expect.poll(() => debtOf(site.state(), 'c1')).toBe(0);
    const paid = page.getByRole('region', { name: 'الزبون' }).locator('.mh-facts');
    await expect(paid).toContainText(`دفع ${cash({ u: 1200, l: 30_000 })}`);
    await check(page);
  });

  test('change that the drawer does not have is said before saving, but not to who counts blind', async ({
    page,
    site,
  }) => {
    site.addDay(20);
    await openShop(page, site, 'رنا');
    const giveTooMuch = async () => {
      await goTo(page, 'الدفتر');
      await main(page)
        .getByRole('button', { name: /^أبو حسن/ })
        .click();
      await button(page, 'مبلغ تاني').click();
      await page.getByLabel('قديش دفع بالليرة؟').fill('100000000');
      await expect(page.getByText('أكتر من اللي عليه')).toBeVisible();
    };
    await giveTooMuch();
    await expect(page.getByText(short)).toHaveCount(0);
    await page.getByRole('dialog').getByRole('button', { name: 'رجوع' }).click();
    await changePerson(page, 'صاحب المحل');
    await giveTooMuch();
    await expect(page.getByText(short)).toBeVisible();
    await check(page);
  });

  test('each move shows its lira at the rate of its own day, and what is owed at the rate of today', async ({
    page,
    site,
  }) => {
    const owe = (at: number, rate: number) =>
      site.server.add({
        type: 'debtBefore',
        customerId: 'c1',
        amount: 1000,
        owedU: 1000,
        owedL: 0,
        rate,
        id: `old-${at}`,
        at,
        by: 'u-owner',
      });
    owe(1, 50_000);
    owe(2, 89_500);
    await openShop(page, site);
    await goTo(page, 'الدفتر');
    await main(page)
      .getByRole('button', { name: /^أبو حسن/ })
      .click();
    await expect(page.locator('.debts__balance')).toContainText(lbp(1_790_000));
    const moves = page.getByRole('region', { name: 'الزبون' }).locator('.mh-facts');
    await expect(moves).toContainText(lbp(500_000));
    await expect(moves).toContainText(lbp(895_000));
  });

  test('a debt from before, with a new customer and later, is no sale and no money in the drawer', async ({
    page,
    site,
  }) => {
    await openShop(page, site);
    await goTo(page, 'الدفتر');
    const drawer = site.state().drawer;
    await button(page, 'زبون جديد').click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('الاسم').fill('ست نهى');
    await sheet.getByLabel('بالليرة').fill('1.000.000');
    await expect(sheet).toContainText('$11.17');
    await check(page);
    await sheet.getByRole('button', { name: 'احفظ' }).click();
    await expect(page.getByRole('heading', { name: 'ست نهى' })).toBeVisible();
    const nuha = () => site.state().customers.at(-1);
    await expect.poll(nuha).toMatchObject({ name: 'ست نهى', balance: 1117 });
    await expect(main(page).getByText('من قبل ·')).toBeVisible();
    await button(page, 'عليه من قبل').click();
    await check(page);
    await sheet.getByLabel('المبلغ بالدولار').fill('5');
    await sheet.getByRole('button', { name: 'زيدو عالدفتر' }).click();
    await expect.poll(nuha).toMatchObject({ balance: 1617 });
    await button(page, 'تراجع').click();
    await expect.poll(nuha).toMatchObject({ balance: 1117 });
    expect(site.state()).toMatchObject({ drawer, sales: [] });
  });

  test('two payments in a row are of the same customer, also when another one owes more by then', async ({
    page,
    site,
  }) => {
    site.addDay(20);
    const [first, second] = site.state().customers.toSorted((a, b) => b.balance - a.balance);
    expect(first!.balance - 500).toBeLessThan(second!.balance);
    await openShop(page, site);
    await goTo(page, 'الدفتر');
    if (isPhone(page)) await button(page, new RegExp(`^${first!.name}`)).click(); // a tablet shows them at once
    await button(page, '$5').click();
    await expect.poll(() => debtOf(site.state(), first!.id)).toBe(first!.balance - 500);
    await button(page, '$5').click();
    await expect.poll(() => debtOf(site.state(), first!.id)).toBe(first!.balance - 1000);
    expect(debtOf(site.state(), second!.id)).toBe(second!.balance);
  });

  test('a new customer; the same name twice is not taken; and a name is put right', async ({
    page,
    site,
  }) => {
    await openShop(page, site);
    await goTo(page, 'الدفتر');
    await button(page, 'زبون جديد').click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('الاسم').fill('ابو حسن');
    await sheet.getByRole('button', { name: 'احفظ' }).click();
    await expect(sheet.getByText('في زبون بهالاسم')).toBeVisible();
    await sheet.getByLabel('الاسم').fill('ست نهى');
    await sheet.getByRole('button', { name: 'احفظ' }).click();
    await expect(page.getByRole('heading', { name: 'ست نهى' })).toBeVisible();
    await button(page, 'غيّر الاسم').click();
    await sheet.getByLabel('الاسم').fill('ست نهى فوق');
    await sheet.getByRole('button', { name: 'احفظ' }).click();
    await expect.poll(() => site.state().customers.at(-1)).toMatchObject({ name: 'ست نهى فوق', balance: 0 });
    expect(site.state().customers).toHaveLength(4);
    await backToList(page);
    await page.getByRole('searchbox').fill('مش هون');
    await expect(page.getByText('ما في زبون بهالاسم')).toBeVisible();
  });
});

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
    await expect(sheet.getByText('بيبقى إلو')).toContainText('$60.00');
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
    await expect(sheet.getByText('بيبقى إلو')).toContainText(lbp(30_000));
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

const count = async (page: Page, u: string, l: string) => {
  await page.getByLabel('دولار', { exact: true }).fill(u);
  await page.getByLabel('ليرة', { exact: true }).fill(l);
  await button(page, 'سكّر الوردية').click();
};

test.describe('the drawer', () => {
  test('a cashier who counts blind sees no number; the owner sees what is missing', async ({
    page,
    site,
  }) => {
    site.addDay();
    const must = expected(site.state().drawer);
    await openShop(page, site, 'رنا');
    await goTo(page, 'الصندوق');
    await expect(main(page)).not.toContainText('$');
    await count(page, String((must.u - 500) / 100), String(must.l));
    await expect(page.getByText('انحفظ العدّ')).toBeVisible();
    await expect(main(page)).not.toContainText(/\$|ناقص|زايد|مزبوط/);
    await check(page);
    await changePerson(page, 'صاحب المحل');
    await goTo(page, 'الصندوق');
    const shifts = page.getByRole('region', { name: 'آخر الورديات' });
    await expect(shifts).toContainText('رنا');
    await expect(shifts).toContainText(/ناقص .*\$5\.00/);
    await check(page);
  });

  test('without the blind count the cashier sees it too, and can count again', async ({ page, site }) => {
    const options = { print: false, cashierDiscount: true, blindCount: false };
    site.server.add({ type: 'optionsSet', options, id: 'o1', at: 1, by: 'u-owner' });
    await openShop(page, site, 'رنا');
    await goTo(page, 'الصندوق');
    await expect(main(page)).toContainText('$100.00');
    await count(page, '100', '2,999,000');
    await expect(page.getByText('الصندوق مش مزبوط')).toBeVisible();
    await button(page, 'تراجع').click();
    await expect(page.getByText('الصندوق مش مزبوط')).toBeHidden();
    await count(page, '100', '3.000.000');
    await expect(page.getByText('الصندوق مزبوط')).toBeVisible();
    await expect.poll(() => site.state().shifts).toHaveLength(1);
  });

  test('the owner takes cash out: not an expense, on its own line, and the count is right after it', async ({
    page,
    site,
  }) => {
    await openShop(page, site, 'رنا');
    await goTo(page, 'الصندوق');
    await expect(button(page, 'سكّر الوردية')).toBeVisible();
    await expect(button(page, 'سحب من الصندوق')).toHaveCount(0);
    await changePerson(page, 'صاحب المحل');
    await goTo(page, 'الصندوق');
    await button(page, 'سحب من الصندوق').click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('دولار').fill('60');
    await sheet.getByLabel('ليرة').fill('1,000,000');
    await sheet.getByLabel('ملاحظة').fill('عالبيت');
    await expect(sheet.getByText('بيبقى بالصندوق')).toContainText(/\$40\.00.*2,000,000/);
    await check(page);
    await sheet.getByRole('button', { name: 'سجّل السحب' }).click();
    await expect(page.getByRole('region', { name: 'سحبنا اليوم' })).toContainText(/عالبيت.*\$60.*1,000,000/);
    await check(page);
    await count(page, '40', '2,000,000');
    await expect(page.getByText('الصندوق مزبوط')).toBeVisible();
    const shifts = page.getByRole('region', { name: 'آخر الورديات' });
    await expect(shifts).toContainText(/سحب من الصندوق: .*\$60.*1,000,000/);
    await expect.poll(() => site.state().shifts).toHaveLength(1);
    expect(site.state()).toMatchObject({ spent: [], taken: [{ u: 6000, l: 1_000_000, note: 'عالبيت' }] });
    await goTo(page, 'تقارير');
    await expect(page.getByRole('region', { name: 'الصندوق' })).toContainText(/\$60.*1,000,000/);
    await check(page);
  });

  test('a manager takes cash out too, and is told when it is more than there is', async ({ page, site }) => {
    site.server.people.push({ ...RANA, id: 'u-karim', name: 'كريم', role: 'manager' });
    await openShop(page, site, 'كريم');
    await goTo(page, 'الصندوق');
    await button(page, 'سحب من الصندوق').click();
    const sheet = page.getByRole('dialog');
    await sheet.getByLabel('دولار').fill('100');
    await expect(sheet.getByText('بيبقى بالصندوق')).toBeVisible();
    await sheet.getByLabel('دولار').fill('500');
    await expect(sheet).toContainText(`${short}. ناقص ${usd(40_000)}`);
    await check(page);
    await sheet.getByRole('button', { name: 'سجّل السحب' }).click();
    await expect.poll(() => site.state().taken).toMatchObject([{ u: 50_000, l: 0 }]);
  });

  test('a count with a hole or a wrong number is not written; without internet it is', async ({
    page,
    site,
    context,
  }) => {
    await openShop(page, site);
    await context.setOffline(true);
    await goTo(page, 'الصندوق');
    await expect(button(page, 'سكّر الوردية')).toBeDisabled();
    await count(page, '100', '');
    await expect(page.getByText('اكتب 0 إذا ما في')).toBeVisible();
    await count(page, '1000000.01', '0');
    await expect(page.getByText('المبلغ أكبر من اللازم')).toBeVisible();
    await check(page);
    await count(page, '0', '0');
    await expect(page.getByText('الصندوق مش مزبوط')).toBeVisible();
    await context.setOffline(false);
    await expect.poll(() => site.state().shifts).toHaveLength(1);
    expect(site.state().shifts[0]).toMatchObject({ countedU: 0, expectedU: 10_000 });
    await expect(main(page)).toContainText(usd(0));
  });
});
