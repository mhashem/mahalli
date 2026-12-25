import { readFile } from 'node:fs/promises';
import type { Browser, Page } from '@playwright/test';
import { devices, expect } from '@playwright/test';
import { PASSWORD } from '../server/test.ts';
import { plain, readQr, sheet, tap, title } from '../owner/steps.ts';
import { button, goTo, openInvoice, pin, tile } from '../screens/site.ts';

/** Every device has a browser of its own, with the clock of the shop. */
export const PHONE = { ...devices['Pixel 7'], timezoneId: 'Asia/Beirut' };
export const TABLET = {
  ...devices['Desktop Chrome'],
  viewport: { width: 1280, height: 800 },
  hasTouch: true,
  timezoneId: 'Asia/Beirut',
};
type Device = typeof PHONE | typeof TABLET;
export const device = async (browser: Browser, kind: Device): Promise<Page> =>
  (await browser.newContext(kind)).newPage();

export async function signUp(page: Page): Promise<void> {
  await page.goto('/owner');
  await tap(page, /افتح حساب/);
  await page.getByLabel('اسم المحل').fill('ميني ماركت الساحة');
  await page.getByLabel('وين المحل؟').fill('الحمرا');
  await tap(page, 'كمّل');
  await page.getByLabel('كم دولار بالدرج هلّق؟').fill('100');
  await page.getByLabel('كم ليرة بالدرج هلّق؟').fill('3,000,000');
  await tap(page, 'كمّل');
  await page.getByLabel('اسمك').fill('كريم');
  await page.getByLabel('رقم التلفون').fill('03 000 001');
  await page.getByLabel('كلمة السر').fill(PASSWORD);
  await tap(page, 'افتح المحل');
}

interface Person {
  name: string;
  pin: string;
  branch: string;
  /** Who has one also signs in to the portal */
  phone?: string;
}
export async function addPerson(owner: Page, person: Person): Promise<void> {
  await owner.goto('/owner/people');
  await tap(owner, 'موظف جديد');
  const form = sheet(owner);
  await form.getByLabel('الاسم').fill(person.name);
  if (person.phone) {
    await form.getByRole('button', { name: 'مدير' }).click();
    await form.getByLabel('رقم التلفون').fill(person.phone);
    await form.getByLabel('كلمة السر').fill(PASSWORD);
  }
  await form.getByLabel('الرقم السرّي').fill(person.pin);
  for (const box of await form.getByRole('switch').all()) {
    const wanted = (await box.innerText()).includes(person.branch);
    if ((await box.isChecked()) !== wanted) await box.click();
  }
  await form.getByRole('button', { name: 'زيد الموظف' }).click();
  await expect(title(owner, person.name)).toBeVisible();
}

/** The owner makes a code on their own screen, and `till` opens what the camera reads there. */
export async function readCode(owner: Page, till: Page): Promise<void> {
  await tap(owner, 'طلّع الكود');
  const address = await readQr(owner);
  expect(address).toMatch(/\/#enroll=.{20,}$/);
  await till.goto(address ?? '');
  await button(till, 'بعدين').click();
  await expect(owner.getByText('ارتبطت الكاسة')).toBeVisible({ timeout: 10_000 });
  await tap(owner, 'خلصنا');
}
export async function addTill(owner: Page, branch: string, till: Page): Promise<void> {
  await owner.goto('/owner/branches');
  await owner.getByRole('button', { name: new RegExp(`^${branch}`) }).click();
  await tap(owner, 'زيد كاسة');
  await readCode(owner, till);
}

export async function start(till: Page, name: string, digits: string): Promise<void> {
  await button(till, name).click();
  await pin(till, digits);
  // working the PIN out takes long on purpose
  await expect(till.getByRole('banner')).toBeVisible({ timeout: 15_000 });
}

export const GOODS = [
  ['الاسم', 'سعر البيع', 'الكلفة', 'الكمية'],
  ['خبز عربي', '0.75', '0.60', '46'],
  ['حليب', '1.90', '1.55', '16'],
  ['قهوة', '4.00', '3.10', '7'],
  ['مي', '0.50', '0.32', '64'],
];
export async function bringGoods(till: Page): Promise<void> {
  await goTo(till, 'بضاعة');
  await button(till, 'من Excel').click();
  await till.getByLabel('لزّق هون').fill(GOODS.map((row) => row.join('\t')).join('\n'));
  await button(till, 'شوف شو فهمنا').click();
  await button(till, 'احفظ 4 غرض').click();
  await expect(till.getByText('انحفظ 4 غرض')).toBeVisible();
}

/** Sells: a tap for each piece, then `pay`, and on to the next customer. */
export async function sell(till: Page, names: string[], pay: () => Promise<void>): Promise<void> {
  await goTo(till, 'بيع');
  for (const name of names) await tile(till, name).click();
  await openInvoice(till);
  await button(till, 'قبض').click();
  await pay();
  await button(till, 'زبون جديد').click();
}
export const inCash = (till: Page) => () => button(till, 'تمّت البيعة').click();
export const byCard = (till: Page) => () => button(till, 'بطاقة').click();
/** Whole lira notes, and what the screen says to give back */
export const inLira = (till: Page, note: string, back: string[]) => async () => {
  await button(till, note).click();
  for (const part of back) await expect(till.locator('.pay__change')).toContainText(part);
  await button(till, 'تمّت البيعة').click();
};
export const asDebt = (till: Page, name: string) => async () => {
  await button(till, 'عالدفتر').click();
  await till.getByRole('dialog').getByRole('searchbox').fill(name);
  await button(till, `زيد «${name}»`).click();
  await expect(till.getByRole('heading', { name: 'تسجّلت عالدفتر' })).toBeVisible();
};

/** A date has a comma of its own, in quotes. */
const cells = (line: string) =>
  line.replace(/"([^"]*)"/g, (_, quoted: string) => quoted.replaceAll(',', '')).split(',');
/** The rows of a file for Excel, without the mark in front */
export async function fileOf(page: Page, press: () => Promise<void>): Promise<string[][]> {
  const [file] = await Promise.all([page.waitForEvent('download'), press()]);
  const text = (await readFile(await file.path(), 'utf8')).replace('\ufeff', '').trim();
  return text.split(/\r?\n/).map(cells);
}
/** `{'المبيعات': '$9.45', ...}` */
export const numbersOf = async (page: Page): Promise<Record<string, string>> => {
  const all = await page.locator('dl.mh-kpis > div').all();
  const pairs = all.map(async (one) => [
    await one.locator('dt').innerText(),
    plain(await one.locator('dd').first().innerText()).split('\n')[0],
  ]);
  return Object.fromEntries(await Promise.all(pairs));
};
