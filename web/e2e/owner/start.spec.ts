import type { Page } from '@playwright/test';
import jsqr from 'jsqr';
import { expect, PASSWORD, test } from '../server/test.ts';
import {
  addBranch,
  branchesOf,
  fillSignIn,
  OWNER,
  place,
  sheet,
  signIn,
  sync,
  tap,
  title,
  toast,
} from './steps.ts';

// the package is an old one: node and TypeScript do not agree on where its function is
const readCode = (jsqr as unknown as { default?: typeof jsqr }).default ?? jsqr;

/** What the camera of another device reads */
async function readQr(page: Page): Promise<string | undefined> {
  const image = await page.getByRole('img', { name: 'كود الكاسة' }).evaluate(async (svg) => {
    const picture = new Image();
    picture.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    await picture.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 400 });
    const pen = canvas.getContext('2d')!;
    pen.drawImage(picture, 0, 0, 400, 400);
    return [...pen.getImageData(0, 0, 400, 400).data];
  });
  return readCode(Uint8ClampedArray.from(image), 400, 400)?.data;
}

test('from nothing to the first till: three questions, a PIN and a code', async ({ page, server }) => {
  const started = Date.now();
  await page.goto('/owner');
  await tap(page, /افتح حساب/);
  await page.getByLabel('اسم المحل').fill('دكان الزاوية');
  await page.getByLabel('وين المحل؟').fill('الحمرا');
  await tap(page, 'كمّل');
  await expect(page.getByLabel('سعر الدولار بالليرة')).toHaveValue('89,500');
  await tap(page, 'كمّل');
  await page.getByLabel('اسمك').fill('هدى');
  await page.getByLabel('رقم التلفون').fill('03 000 009');
  await page.getByLabel('كلمة السر').fill(PASSWORD);
  await tap(page, 'افتح المحل');

  // straight to the till, without looking for it
  await expect(title(page, 'اربط الكاسة')).toBeVisible();
  await page.getByLabel('رقمك السرّي').fill('1234');
  await tap(page, 'طلّع الكود');
  const open = page.getByRole('link', { name: 'افتح الكاسة هون' });
  const link = (await open.getAttribute('href')) ?? '';
  expect(link).toMatch(new RegExp(`^${server.url}/#enroll=.{20,}$`));
  expect(await readQr(page)).toBe(link);
  await expect(page.getByText('ناطرين الكاسة')).toBeVisible();

  const { people, branch } = await sync(server.url, decodeURIComponent(link.split('=')[1] ?? ''));
  expect(branch.name).toBe('الحمرا');
  expect(people.map((p) => p.name)).toEqual(['هدى']);
  await expect(page.getByText('ارتبطت الكاسة')).toBeVisible({ timeout: 10_000 });
  expect(Date.now() - started).toBeLessThan(120_000);
  await tap(page, 'خلصنا');
  await expect(page.getByText('بعنا اليوم')).toBeVisible();
});

/** Everywhere a page can leave something behind */
const kept = () => [
  document.documentElement.outerHTML,
  { ...localStorage },
  { ...sessionStorage },
  location.href,
];
test('a code that no till used is not a till: the first page still asks for one, in a branch that is on', async ({
  page,
  server,
  signUp,
}) => {
  const owner = await signUp(OWNER);
  const [first] = await branchesOf(owner);
  const second = await addBranch(owner, 'جبيل');
  await owner.send('PATCH', `/branches/${first?.id}`, { active: false });
  await signIn(page);
  await tap(page, 'اربط الكاسة');
  await expect(page).toHaveURL(new RegExp(`/branches/${second.id}/till$`));
  await page.getByLabel('رقمك السرّي').fill('1234');
  await page.getByRole('main').getByRole('button', { name: 'طلّع الكود' }).dblclick();
  const link = await page.getByRole('link', { name: 'افتح الكاسة هون' }).getAttribute('href');
  const token = decodeURIComponent(link?.split('=')[1] ?? '');
  expect(await owner.get<object[]>(`/branches/${second.id}/devices`)).toHaveLength(1); // two taps, one till

  // gone before the other device read it: the code is nowhere any more
  await place(page, 'اليوم');
  await page.goBack();
  await expect(page.getByRole('button', { name: 'طلّع الكود' })).toBeVisible();
  expect(JSON.stringify(await page.evaluate(kept))).not.toContain(token);
  await place(page, 'اليوم');
  await expect(page.getByText('باقي خطوة')).toBeVisible();
  await sync(server.url, token);
  await page.reload();
  await expect(page.getByText('كلو تمام')).toBeVisible();
  await expect(page.getByText('باقي خطوة')).toHaveCount(0);
});

test('«open here» makes a till of this device, and the code is not in its history', async ({
  page,
  signUp,
}) => {
  const owner = await signUp(OWNER);
  const [first] = await branchesOf(owner);
  await signIn(page, OWNER.phone, `/owner/branches/${first?.id}/till`);
  await page.getByLabel('رقمك السرّي').fill('1234');
  await tap(page, 'طلّع الكود');
  const open = page.getByRole('link', { name: 'افتح الكاسة هون' });
  const token = (await open.getAttribute('href'))?.split('=')[1] ?? '';
  await open.click();
  const person = page.getByRole('button', { name: OWNER.name });
  const later = page.getByRole('button', { name: 'بعدين' }); // a phone is first asked to install it
  await expect(person.or(later)).toBeVisible();
  if (await later.isVisible()) await later.click();
  await expect(person).toBeVisible();
  expect(page.url()).not.toContain(token);
  await page.goBack();
  await expect(title(page, 'اربط الكاسة')).toBeVisible();
  expect(JSON.stringify(await page.evaluate(kept))).not.toContain(token);
  await page.goForward();
  await expect(person.or(later)).toBeVisible();
  expect(page.url()).not.toContain(token);
});

test('says at each question what is missing, and keeps what was typed on the way back', async ({
  page,
  signUp,
}) => {
  await signUp(OWNER);
  await page.goto('/owner/signup');
  await tap(page, 'كمّل');
  await expect(page.getByLabel('اسم المحل')).toHaveAccessibleDescription('اكتب اسم المحل');
  await page.getByLabel('اسم المحل').fill('دكان الزاوية');
  await page.getByLabel('وين المحل؟').fill('الحمرا');
  await tap(page, 'كمّل');
  await page.getByLabel('سعر الدولار بالليرة').fill('');
  await tap(page, 'كمّل');
  await expect(page.getByLabel('سعر الدولار بالليرة')).toHaveAccessibleDescription(/اكتب/);
  await page.getByLabel('سعر الدولار بالليرة').fill('٩٠٠٠٠');
  await tap(page, 'كمّل');
  await page.goBack();
  await expect(page.getByLabel('سعر الدولار بالليرة')).toHaveValue('٩٠٠٠٠');
  await tap(page, 'رجوع');
  await expect(page.getByLabel('اسم المحل')).toHaveValue('دكان الزاوية');
  await tap(page, 'كمّل');
  await tap(page, 'كمّل');
  await page.getByLabel('اسمك').fill('هدى');
  await page.getByLabel('رقم التلفون').fill(OWNER.phone);
  await page.getByLabel('كلمة السر').fill('short');
  await tap(page, 'افتح المحل');
  await expect(page.getByLabel('كلمة السر')).toHaveAccessibleDescription(/8/);
  await page.getByLabel('كلمة السر').fill(PASSWORD);
  await tap(page, 'افتح المحل');
  await expect(page.getByRole('alert')).toContainText('هالرقم مستعمل');
});

test('session ended elsewhere: back to sign in, and then to the same page', async ({
  page,
  server,
  signUp,
}) => {
  await signUp(OWNER);
  await signIn(page, OWNER.phone, '/owner/reports?range=week');
  await expect(page.getByRole('button', { name: '7 أيام' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('ما في فواتير')).toBeVisible(); // nothing is still on its way
  await server.sql('delete from sessions');
  await page.getByRole('button', { name: 'مبارح' }).click();
  await expect(page.getByRole('alert')).toContainText('خلصت الجلسة');
  await fillSignIn(page);
  await expect(page.getByRole('button', { name: 'مبارح' })).toHaveAttribute('aria-pressed', 'true');
  expect(new URL(page.url()).pathname).toBe('/owner/reports');
});

test('a new password ends the other sessions and not this one', async ({ page, signUp }) => {
  const elsewhere = await signUp(OWNER);
  await signIn(page, OWNER.phone, '/owner/account');
  await tap(page, 'غيّر كلمة السر');
  await sheet(page).getByLabel('كلمة السر هلّق').fill('not the password');
  await sheet(page).getByLabel('كلمة السر الجديدة').fill(`${PASSWORD}2`);
  await sheet(page).getByRole('button', { name: 'احفظ' }).click();
  await expect(sheet(page).getByRole('alert')).toBeVisible();
  await sheet(page).getByLabel('كلمة السر هلّق').fill(PASSWORD);
  await sheet(page).getByRole('button', { name: 'احفظ' }).click();
  await expect(toast(page)).toContainText('تغيّرت كلمة السر');
  await expect(elsewhere.get('/me')).rejects.toThrow('401');
  await tap(page, 'اطلع');
  await fillSignIn(page, OWNER.phone, `${PASSWORD}2`);
  await expect(title(page, 'حسابي')).toBeVisible();
});

test('says how the subscription stands, and that selling goes on when it is late', async ({
  page,
  server,
  signUp,
}) => {
  await signUp(OWNER);
  await signIn(page, OWNER.phone, '/owner/account');
  await expect(page.getByText('باقي 14 يوم')).toBeVisible();
  await server.sql(`update subscriptions set trial_ends = now() - interval '3 days 1 hour'`);
  await page.goto('/owner');
  await expect(page.getByText(/البيع .*ماشي/)).toBeVisible();
});

test('a branch is added with the items of another, gets a till, and is turned off and back', async ({
  page,
  server,
  signUp,
}) => {
  const owner = await signUp(OWNER);
  await signIn(page, OWNER.phone, '/owner/branches');
  await tap(page, 'فرع جديد');
  await sheet(page).getByLabel('اسم الفرع').fill('جبيل');
  await sheet(page).getByRole('button', { name: 'الحمرا' }).click();
  await sheet(page).getByRole('button', { name: 'افتح الفرع' }).click();
  await expect(title(page, 'جبيل')).toBeVisible();

  await tap(page, 'زيد كاسة');
  await tap(page, 'طلّع الكود');
  await expect(page.getByLabel('رقمك السرّي')).toHaveAccessibleDescription(/4 أرقام/); // nobody has one yet
  await page.getByLabel('رقمك السرّي').fill('1234');
  await tap(page, 'طلّع الكود');
  const link = await page.getByRole('link', { name: 'افتح الكاسة هون' }).getAttribute('href');
  const token = decodeURIComponent(link?.split('=')[1] ?? '');
  await sync(server.url, token);
  await expect(page.getByText('ارتبطت الكاسة')).toBeVisible({ timeout: 10_000 });
  await place(page, 'الفروع');
  await page.getByRole('button', { name: /جبيل/ }).click();
  await tap(page, /الكاسة/);
  await sheet(page).getByRole('button', { name: 'وقّف هالكاسة' }).click();
  await expect(toast(page)).toContainText('وقفت');
  await expect(sync(server.url, token)).rejects.toThrow('401');

  await page.getByRole('switch', { name: 'الفرع شغّال' }).click();
  await expect(toast(page)).toContainText('توقّف');
  const active = async () => (await owner.get<{ active: boolean }[]>('/branches')).map((b) => b.active);
  expect(await active()).toEqual([true, false]);
  await toast(page).getByRole('button', { name: 'تراجع' }).click();
  await expect(page.getByRole('switch', { name: 'الفرع شغّال' })).toBeChecked();
  expect(await active()).toEqual([true, true]);
});

test('a page of a branch that is not theirs says so', async ({ page, signUp }) => {
  await signUp(OWNER);
  const other = await signUp({ account: 'دكان تاني', name: 'سامي', phone: '03 000 005' });
  const { id } = await addBranch(other, 'صور');
  await signIn(page, OWNER.phone, `/owner/branches/${id}`);
  await expect(page.getByText('ما لقينا هالفرع')).toBeVisible();
});
