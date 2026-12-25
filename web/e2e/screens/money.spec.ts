import { expect, type Page } from '@playwright/test';
import { usd } from '../../src/domain/money.ts';
import { expected, type State } from '../../src/domain/state.ts';
import { backToList, button, changePerson, check, goTo, isPhone, openShop, test } from './site.ts';

const main = (page: Page) => page.getByRole('main');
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
    expect(site.state().drawer.debts).toBe(owed + 200);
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
    await sheet.getByRole('button', { name: 'دفعناله' }).click();
    await expect.poll(owed).toBe(6000);
    await main(page).getByRole('button', { name: 'دفعناله' }).click();
    await expect.poll(owed).toBe(0);
    await expect(button(page, 'خالص')).toBeDisabled();
    expect(site.state().drawer.out).toBe(10_000);
    await check(page);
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
