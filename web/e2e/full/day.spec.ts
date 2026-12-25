import type { Browser, Page } from '@playwright/test';
import { invoiceLabel } from '../../src/domain/invoice.ts';
import { ADMIN, expect, test, type Caller } from '../server/test.ts';
import type { RealServer } from '../server/server.ts';
import { signIn as adminIn } from '../admin/steps.ts';
import { fillSignIn, place, plain, signIn as ownerIn } from '../owner/steps.ts';
import { backToList, button, goTo } from '../screens/site.ts';
import {
  addPerson,
  addTill,
  asDebt,
  bringGoods,
  byCard,
  device,
  fileOf,
  inCash,
  inLira,
  numbersOf,
  PHONE,
  readCode,
  sell,
  signUp,
  start,
  TABLET,
} from './steps.ts';

const { step } = test;

/** What the day comes to, worked out by hand from the prices in `GOODS` and the sales below. */
const HAMRA = { sales: '$9.45', profit: '$2.04', spent: '$1.25', count: '4', average: '$2.36' };
const BOTH = { sales: '$11.45', profit: '$2.76', spent: '$1.25', count: '5', average: '$2.29' };

interface Day {
  server: RealServer;
  owner: Page;
  /** Two in الحمرا: the counter's, with رنا, and the owner's own phone. One in جبيل, with هدى. */
  counter: Page;
  pocket: Page;
  jbeil: Page;
}
const online = (till: Page) => button(till, 'في إنترنت');
const invoice = (till: Page, sum: string) =>
  till.getByRole('main').getByRole('button', { name: new RegExp(`^فاتورة .*\\${sum}`) });

async function open({ owner, counter, pocket, jbeil }: Day) {
  await step('the owner opens the shop and its first till, and brings the goods from a sheet', async () => {
    await signUp(owner);
    await owner.getByLabel('رقمك السرّي').fill('1234');
    await readCode(owner, counter);
    await start(counter, 'كريم', '1234');
    await bringGoods(counter);
    await expect(online(counter)).toBeVisible(); // the goods are there, to copy
  });
  await step('a second branch with the same goods, two more people and two more tills', async () => {
    await place(owner, 'الفروع');
    await button(owner, 'فرع جديد').click();
    const form = owner.getByRole('dialog');
    await form.getByLabel('اسم الفرع').fill('جبيل');
    await form.getByRole('button', { name: 'الحمرا' }).click();
    await form.getByRole('button', { name: 'افتح الفرع' }).click();
    await expect(form).toHaveCount(0);
    await addPerson(owner, { name: 'رنا', pin: '2580', branch: 'الحمرا' });
    await addPerson(owner, { name: 'هدى', pin: '4321', branch: 'جبيل', phone: '03 000 002' });
    await addTill(owner, 'الحمرا', pocket);
    await addTill(owner, 'جبيل', jbeil);
  });
  await step('each works where they belong', async () => {
    await expect(button(jbeil, 'رنا')).toHaveCount(0);
    await start(jbeil, 'هدى', '4321');
    await start(pocket, 'كريم', '1234');
    await counter.getByTitle('قفّل الشاشة').click();
    await expect(button(counter, 'رنا')).toBeVisible({ timeout: 15_000 });
    await expect(button(counter, 'هدى')).toHaveCount(0);
    await start(counter, 'رنا', '2580');
  });
}

async function trade({ server, counter, pocket, jbeil }: Day) {
  await step('both tills of a branch sell', async () => {
    await sell(counter, ['خبز عربي', 'خبز عربي', 'حليب'], inCash(counter)); // 3.40
    await sell(counter, ['قهوة'], inCash(counter)); // 4.00, brought back later
    await sell(jbeil, ['مي', 'مي', 'مي', 'مي'], byCard(jbeil)); // 2.00
    await goTo(pocket, 'فواتير');
    await expect(invoice(pocket, '$4.00')).toBeVisible({ timeout: 15_000 });
  });
  await step('one goes offline, the server is cut and comes back, and selling never stops', async () => {
    await pocket.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
    await pocket.context().setOffline(true);
    await sell(pocket, ['حليب', 'حليب'], asDebt(pocket, 'أبو حسن')); // 3.80
    await server.stop();
    await pocket.reload(); // even the page itself is still there
    await start(pocket, 'كريم', '1234');
    await sell(pocket, ['مي', 'مي', 'مي'], inLira(pocket, '500 ألف', ['$4', '8,000'])); // 1.50
    await sell(counter, ['خبز عربي'], inCash(counter)); // 0.75
    await expect(button(counter, 'بلا إنترنت (1 ناطر)')).toBeVisible();
    await expect(button(pocket, 'بلا إنترنت (3 ناطر)')).toBeVisible(); // the customer is one too
    await server.start();
    await pocket.context().setOffline(false);
  });
  await step('by themselves they catch up, and each has the sales of the other', async () => {
    for (const till of [counter, pocket]) await expect(online(till)).toBeVisible({ timeout: 60_000 });
    await goTo(counter, 'فواتير');
    await goTo(pocket, 'فواتير');
    // the counter is till 1 and the phone till 2: apart from each other, they still gave no number twice
    const given = {
      '$3.40': 1_001_001,
      '$4.00': 1_001_002,
      '$0.75': 1_001_003,
      '$3.80': 2_001_001,
      '$1.50': 2_001_002,
    };
    for (const till of [counter, pocket])
      for (const [sum, no] of Object.entries(given))
        await expect(invoice(till, sum)).toContainText(invoiceLabel(no), { timeout: 15_000 });
  });
}

async function afterwards({ counter, pocket }: Day) {
  await step('the coffee of the counter is brought back at the other till', async () => {
    await invoice(pocket, '$4.00').click();
    await button(pocket, 'رجّع البيعة').click();
    await expect(pocket.getByText(/رجّعلو .*\$4/)).toBeVisible();
    await expect(invoice(counter, '$4.00')).toContainText('مرتجعة', { timeout: 15_000 });
  });
  await step('a part of the debt is paid at the counter', async () => {
    await goTo(counter, 'الدفتر');
    await button(counter, 'مبلغ تاني').click();
    const sheet = counter.getByRole('dialog');
    await sheet.getByLabel('قديش دفع بالدولار؟').fill('2');
    await sheet.getByRole('button', { name: 'سجّل الدفعة' }).click();
    await goTo(pocket, 'الدفتر');
    const debtor = pocket.getByRole('main').getByRole('button', { name: /^أبو حسن/ });
    await expect(debtor).toContainText('$1.80', { timeout: 15_000 });
  });
  await step('the rest of it in lira, and nothing is left over from rounding', async () => {
    await button(counter, /^كلّن بالليرة: .*161,000/).click();
    const debtor = pocket.getByRole('main').getByRole('button', { name: /^أبو حسن/ });
    await expect(debtor).toContainText('$0.00', { timeout: 15_000 });
    await expect(debtor).toContainText('ما عليه شي');
  });
  await step('an expense, and bread that arrived', async () => {
    await goTo(pocket, 'مصاريف');
    await pocket.getByLabel('المبلغ بالدولار').fill('1.25');
    await button(pocket, 'سجّل المصروف').click();
    await goTo(pocket, 'بضاعة');
    await pocket
      .getByRole('main')
      .getByRole('button', { name: /^خبز عربي/ })
      .click();
    await button(pocket, '+12').click();
    await expect(pocket.getByLabel('الباقي (جرد)')).toHaveValue('55'); // 46 - 3 + 12
    await backToList(pocket);
    await expect(online(pocket)).toBeVisible();
  });
}

/**
 * Must be there: $100 + 3.40 + 0.75 - 4 of change + 2 of the debt - 1.25 - 50 taken home, and
 * 3,000,000 + 492,000 + 161,000 of the debt - 1,000,000 taken home, in lira.
 */
async function close({ counter, pocket }: Day) {
  await step('the owner takes some of it home', async () => {
    await goTo(pocket, 'الصندوق');
    await button(pocket, 'سحب من الصندوق').click();
    const sheet = pocket.getByRole('dialog');
    await sheet.getByLabel('دولار').fill('50');
    await sheet.getByLabel('ليرة').fill('1,000,000');
    await sheet.getByRole('button', { name: 'سجّل السحب' }).click();
    await expect(pocket.getByRole('region', { name: 'سحبنا اليوم' })).toContainText('$50');
    await expect(online(pocket)).toBeVisible();
  });
  await step('رنا counts a dollar less than there must be, and is not told', async () => {
    await goTo(counter, 'الصندوق');
    await button(counter, /إنترنت/).click();
    await button(counter, 'جرّب هلّق').click(); // so that the expense of the other till is in, and the cash that was taken
    await expect(button(counter, 'جرّب هلّق')).toBeEnabled();
    await counter.keyboard.press('Escape');
    await counter.getByLabel('دولار', { exact: true }).fill('49.90');
    await counter.getByLabel('ليرة', { exact: true }).fill('2,653,000');
    await button(counter, 'سكّر الوردية').click();
    await expect(counter.getByText('انحفظ العدّ')).toBeVisible();
    await expect(counter.getByRole('main')).not.toContainText(/ناقص|\$/);
  });
  await step('the owner is', async () => {
    const shifts = pocket.getByRole('region', { name: 'آخر الورديات' });
    await expect(shifts).toContainText(/رنا.*ناقص .*\$1\.00/, { timeout: 15_000 });
    await expect(shifts.locator('.drawer__gap')).not.toContainText('ل.ل');
    await expect(shifts).toContainText(/سحب من الصندوق: .*\$50.*1,000,000/);
  });
}

const kpis = (n: typeof BOTH, profit: string) => ({
  المبيعات: n.sales,
  [profit]: n.profit,
  ...(profit === 'الربح' ? { الفواتير: n.count } : { 'عدد الفواتير': n.count }),
  'معدّل الفاتورة': n.average,
  المصاريف: n.spent,
});
/** What must be the same in both files: who sold, how it was paid, the sum, the rate, and whether it came back */
const same = (rows: string[][], from: number) =>
  rows.map((r) => [r[from], ...r.slice(from + 2)].join(' ')).toSorted();

async function agree({ owner, pocket }: Day) {
  const [till, tillFile] = await step('the report of the till', async () => {
    await goTo(pocket, 'تقارير');
    await expect.poll(() => numbersOf(pocket)).toEqual(kpis(HAMRA, 'الربح قبل المصاريف'));
    await expect(pocket.getByRole('region', { name: 'الصندوق' })).toContainText(/\$50.*1,000,000/);
    const rows = await fileOf(pocket, () => button(pocket, 'نزّل Excel').click());
    return [rows.slice(1, -2), rows.at(-1)];
  });
  await step('the first page of the owner, with what needs a look', async () => {
    await owner.goto('/owner');
    await expect(owner.locator('.mh-amount-hero')).toContainText(BOTH.sales);
    await expect(owner.getByRole('main')).toContainText('$1.00'); // the drawer
  });
  await step('the report of the owner and its file, over both and of one branch', async () => {
    await place(owner, 'تقارير');
    await expect.poll(() => numbersOf(owner)).toEqual(kpis(BOTH, 'الربح'));
    const main = owner.getByRole('main');
    for (const sum of ['$4.15', '$1.50', '$2.00', '$3.80']) await expect(main).toContainText(sum); // by pay
    await expect(main.getByRole('region', { name: 'الصندوق' })).toContainText(/\$50.*1,000,000/);
    const save = () => owner.getByRole('link', { name: /نزّل/ }).click();
    const all = await fileOf(owner, save);
    expect(all).toHaveLength(1 + 6 + 1);
    expect(all.at(-1)).toContain('11.45');
    await main.getByRole('button', { name: 'الحمرا', exact: true }).click();
    await expect.poll(() => numbersOf(owner)).toEqual(kpis(HAMRA, 'الربح'));
    const rows = await fileOf(owner, save);
    expect(rows.at(-1)).toContain('9.45');
    expect(tillFile).toContain('9.45');
    expect(till).toHaveLength(5);
    expect(same(rows.slice(1, -1), 1)).toEqual(same(till ?? [], 0));
  });
}

/** Words and sums of the day that nobody but the shop may read */
const SECRETS = [/خبز|حليب|قهوة/, /أبو حسن/, /11\.45|9\.45|1145|945/];
async function admin(browser: Browser, server: RealServer) {
  await server.makeAdmin(ADMIN.name, ADMIN.phone);
  const page = await device(browser, TABLET);
  const answers: string[] = [];
  page.on('response', async (r) => {
    if (r.url().includes('/api/')) answers.push(await r.text().catch(() => ''));
  });
  await adminIn(page);
  await place(page, 'المحلات');
  await page.getByText('ميني ماركت الساحة').first().click();
  const card = page.getByRole('region', { name: 'المحل', exact: true });
  for (const text of ['ميني ماركت الساحة', 'الحمرا', 'جبيل', 'الكاسة 2'])
    await expect(card).toContainText(text);
  await page.goto('/admin/audit');
  await expect(page.getByRole('main')).toContainText('ميني ماركت الساحة');
  const seen = [...answers, await page.locator('body').innerText()].join('\n');
  expect(answers.join('')).toContain('ميني ماركت الساحة');
  // ids and times are full of digits
  const said = seen.replaceAll(/[\da-f]{8}-[-\da-f]{27}|\d{10,}/g, '');
  for (const secret of SECRETS) expect(said).not.toMatch(secret);
}

async function stranger(browser: Browser, owner: Page, second: Caller) {
  const branch = await owner.evaluate(async () => {
    const r = await fetch('/api/v1/branches');
    return ((await r.json()) as { id: string }[])[0]?.id ?? '';
  });
  const page = await device(browser, PHONE);
  await ownerIn(page, '03 000 005');
  await expect(page.locator('.mh-amount-hero')).toContainText('$0.00');
  await page.goto('/owner/reports?range=30');
  await expect(page.getByText('ما في فواتير بهالأيام')).toBeVisible();
  expect((await numbersOf(page))['المبيعات']).toBe('$0.00');
  await page.goto(`/owner/branches/${branch}`);
  await expect(page.getByText('ما لقينا هالفرع')).toBeVisible();
  for (const path of ['/owner/people', '/owner/branches']) {
    await page.goto(path);
    await expect(page.getByRole('main')).toContainText(path.endsWith('people') ? 'سامي' : 'الحمرا');
    expect(plain(await page.locator('body').innerText())).not.toMatch(/كريم|رنا|هدى|جبيل/);
  }
  for (const path of ['summary', 'invoices', 'invoices.csv'])
    await expect(second.get(`/reports/${path}?branch=${branch}`)).rejects.toThrow('404');
}

test('a day in two shops comes to the same cent everywhere, and stays theirs', async ({
  browser,
  server,
  signUp: another,
}) => {
  test.setTimeout(300_000);
  const second = await another({ account: 'دكان سامي', name: 'سامي', phone: '03 000 005' });
  const day: Day = {
    server,
    owner: await device(browser, PHONE),
    counter: await device(browser, TABLET),
    pocket: await device(browser, PHONE),
    jbeil: await device(browser, TABLET),
  };
  await open(day);
  await trade(day);
  await afterwards(day);
  await close(day);
  await agree(day);
  await step('the admin sees the account and not what it sells', () => admin(browser, server));
  await step('another owner sees nothing of it', () => stranger(browser, day.owner, second));
  await step('هدى sees her own branch only', async () => {
    await day.owner.context().clearCookies();
    await day.owner.goto('/owner');
    await fillSignIn(day.owner, '03 000 002');
    await expect(day.owner.locator('.mh-amount-hero')).toContainText('$2.00');
  });
});
