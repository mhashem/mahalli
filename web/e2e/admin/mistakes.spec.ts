import type { Page } from '@playwright/test';
import { ADMIN, expect, test, type Caller } from '../server/test.ts';
import { card, idOf, signIn, toast } from './steps.ts';

type SignUp = (shop: { account: string; name: string; phone: string }) => Promise<Caller>;
/** The card of a new shop, opened */
async function openShop(page: Page, signUp: SignUp) {
  const id = await idOf(await signUp({ account: 'محمصة الشرق', name: 'سامي', phone: '03 000 001' }));
  await signIn(page, `/admin/accounts/${id}`);
  await expect(card(page)).toContainText('ما في دفعات بعد');
}
const openPayment = (page: Page) => card(page).getByRole('button', { name: 'سجّل دفعة' }).click();
const COUNT = 'select count(*) from payments';

test.beforeEach(({ server }) => server.makeAdmin(ADMIN.name, ADMIN.phone));

test('an amount that can be read two ways is not taken, and two quick taps are one payment', async ({
  page,
  server,
  signUp,
}) => {
  await openShop(page, signUp);
  await openPayment(page);
  const sheet = page.getByRole('dialog');
  const send = sheet.getByRole('button', { name: 'سجّل الدفعة' });
  for (const wrong of ['', '1.500', '-5', '12a']) {
    await sheet.getByLabel('المبلغ').fill(wrong);
    await send.click();
    await expect(sheet).toContainText('اكتب المبلغ');
  }
  expect(await server.sql(COUNT)).toBe('0');
  await sheet.getByLabel('المبلغ').fill('١٦,٥');
  await send.dblclick();
  await expect(toast(page)).toContainText('$16.50');
  await expect(card(page)).toContainText('$16.50');
  expect(await server.sql('select amount_cents from payments')).toBe('1650');
});

test('a payment whose sheet was closed before the answer still says how it ended', async ({
  page,
  server,
  signUp,
}) => {
  await openShop(page, signUp);
  const { promise: answered, resolve: answer } = Promise.withResolvers<void>();
  await page.route('**/payments', async (route) => {
    if (route.request().method() !== 'POST') return route.fallback();
    await route.fetch(); // it arrives, and its answer is lost
    await answered;
    await route.abort();
  });
  await openPayment(page);
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('المبلغ').fill('10');
  await sheet.getByRole('button', { name: 'سجّل الدفعة' }).click();
  await page.keyboard.press('Escape');
  await expect(sheet).toHaveCount(0);
  await expect.poll(() => server.sql(COUNT)).toBe('1');
  await card(page).getByRole('button', { name: 'غيّر الاشتراك' }).click();
  answer();
  await expect(toast(page)).toContainText('ما منعرف إذا وصلت');
  await expect(sheet).toBeVisible(); // the other one, which stays
  await expect(card(page)).toContainText('$10.00');
});

test('a session that ends before a payment writes nothing, and comes back to the same shop', async ({
  page,
  server,
  signUp,
}) => {
  await openShop(page, signUp);
  await openPayment(page);
  await page.getByRole('dialog').getByLabel('المبلغ').fill('10');
  await server.sql('delete from admin_sessions');
  await page.getByRole('button', { name: 'سجّل الدفعة' }).click();
  await expect(page.getByRole('alert')).toContainText('خلصت الجلسة');
  expect(await server.sql(COUNT)).toBe('0');
  await signIn(page, page.url());
  await expect(card(page)).toContainText('محمصة الشرق');
});

test('a discount that is over before it starts is not taken', async ({ page, server, signUp }) => {
  await openShop(page, signUp);
  await card(page).getByRole('button', { name: 'غيّر الاشتراك' }).click();
  const sheet = page.getByRole('dialog');
  await sheet.getByLabel('الحسم').fill('50');
  await sheet.getByLabel('لأي يوم').fill('2026-01-01');
  await sheet.getByRole('button', { name: 'احفظ' }).click();
  await expect(sheet).toContainText('هاليوم مرق');
  expect(await server.sql('select count(*) from subscriptions where discount_pct is not null')).toBe('0');
});

test('says so when signing out did not work', async ({ page, server }) => {
  await signIn(page);
  await expect(page.getByRole('button', { name: 'اطلع' })).toBeVisible();
  await server.stop();
  await page.getByRole('button', { name: 'اطلع' }).click();
  await expect(toast(page)).toContainText('ما في إنترنت');
});

test('fast typing ends with the rows of what is in the box, however late the first answers come', async ({
  page,
  server,
}) => {
  await server.sql(`
    insert into accounts (name, created_at) select 'محل رقم ' || n, now() - n * interval '1 hour' from generate_series(1, 300) n;
    insert into subscriptions (account_id, trial_ends) select id, now() + interval '9 days' from accounts`);
  await signIn(page, '/admin/accounts');
  const rows = page.locator('tbody tr, button.mh-row');
  await expect(rows).toHaveCount(50);
  const asked: string[] = [];
  await page.route('**/admin/accounts?*', async (route) => {
    const q = new URL(route.request().url()).searchParams.get('q') ?? '';
    asked.push(q);
    // the shorter the search, the later its answer
    await new Promise((done) => setTimeout(done, q.endsWith('23') ? 0 : 1_000));
    await route.continue().catch(() => {}); // the page gave it up
  });
  const box = page.getByRole('searchbox');
  await box.fill('محل رقم 1');
  await expect.poll(() => asked).toEqual(['محل رقم 1']);
  await page.getByRole('button', { name: 'كمان' }).click();
  await box.press('End');
  await box.pressSequentially('23', { delay: 30 });
  await expect(rows).toHaveCount(1);
  await page.waitForTimeout(1_200); // the late ones would be here by now
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText('محل رقم 123');
  expect(asked.filter((q) => q.endsWith('12'))).toEqual([]);
});
