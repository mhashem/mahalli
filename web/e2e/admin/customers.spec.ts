import { ADMIN, expect, PASSWORD, test } from '../server/test.ts';
import { card, idOf, newPlan, place, row, signIn, title, toast } from './steps.ts';

const DAY = 24 * 60 * 60 * 1000;

test('signs in, is told when it is wrong, and comes back to the same page after the session ends', async ({
  page,
  server,
}) => {
  await server.makeAdmin(ADMIN.name, ADMIN.phone);
  await page.goto('/admin/audit');
  await page.getByLabel('رقم التلفون').fill(ADMIN.phone);
  await page.getByLabel('كلمة السر').fill('not the password');
  await page.getByRole('button', { name: 'فوت' }).click();
  await expect(page.getByRole('alert')).toContainText('كلمة السر');
  await page.getByLabel('كلمة السر').fill(PASSWORD);
  await page.getByRole('button', { name: 'فوت' }).click();
  await expect(title(page, 'السجل')).toBeVisible();

  await place(page, 'المحلات');
  await page.getByRole('button', { name: 'تجربة' }).click();
  await server.sql('delete from admin_sessions');
  await page.getByRole('button', { name: 'متأخرين' }).click();
  await expect(page.getByRole('alert')).toContainText('خلصت الجلسة');
  await page.getByLabel('رقم التلفون').fill(ADMIN.phone);
  await page.getByLabel('كلمة السر').fill(PASSWORD);
  await page.getByRole('button', { name: 'فوت' }).click();
  await expect(page.getByRole('button', { name: 'متأخرين' })).toHaveAttribute('aria-pressed', 'true');
  expect(new URL(page.url()).pathname).toBe('/admin/accounts');

  await place(page, 'نظرة عامة');
  await page.getByRole('button', { name: 'اطلع' }).click();
  await expect(page.getByLabel('كلمة السر')).toBeVisible();
});

test('shows every customer with branches, users, subscription and the expected monthly amount', async ({
  page,
  admin,
  server,
  signUp,
}) => {
  const big = await signUp({ account: 'سوبر ماركت الساحة', name: 'كريم', phone: '03 000 001' });
  const second = await big.send<{ id: string }>('POST', '/branches', {
    name: 'جبيل',
    area: 'جبيل',
    rate: 89_500,
    openU: 0,
    openL: 0,
  });
  const cashier = { name: 'رنا', role: 'cashier', pin: '1234', branchIds: [second.id] };
  await big.send('POST', '/users', cashier);
  await big.send('POST', `/branches/${second.id}/devices`, { name: 'صندوق 1' });
  await signUp({ account: 'دكان الزاوية', name: 'هدى', phone: '03 000 002' });
  const plan = await newPlan(admin, 'عادي', [1_000, 500, 150]);
  const id = await idOf(big);
  await admin.send('PATCH', `/admin/accounts/${id}/subscription`, { planId: plan.id });
  await server.sql(
    `update subscriptions set trial_ends = now() - interval '6 days 1 hour' where account_id <> '${id}'`,
  );

  await signIn(page);
  await expect(title(page, /نور/)).toBeVisible();
  await expect(page.getByText('دكان الزاوية')).toBeVisible(); // late, so it needs us
  const total = page.locator('dl.mh-kpis > div').filter({ hasText: 'بالشهر' });
  await expect(total).toContainText('$23.00'); // 10 + 2 branches × 5 + 2 users × 1.5

  await place(page, 'المحلات');
  const first = row(page, 'سوبر ماركت الساحة');
  for (const text of ['فرعين', 'شخصين', 'تجربة، باقي 14 يوم', '$23.00'])
    await expect(first).toContainText(text);
  const other = row(page, 'دكان الزاوية');
  for (const text of ['فرع واحد', 'متأخر 6 أيام']) await expect(other).toContainText(text);

  await first
    .getByRole('button')
    .or(first.and(page.locator('button')))
    .click();
  for (const text of ['الحمرا', 'جبيل', 'صندوق 1', 'عادي', '$23.00', 'ما بتبيّن هون'])
    await expect(card(page)).toContainText(text);

  // beside the list where there is room, in its place on a phone, and the way back is one tap
  const both = (page.viewportSize()?.width ?? 0) >= 1240;
  await expect(other).toBeVisible({ visible: both });
  await card(page).getByRole('button', { name: 'رجوع' }).click();
  await expect(card(page)).toHaveCount(0);
  await expect(other).toBeVisible();
  await page.goBack();
  await expect(card(page)).toBeVisible();
  await page.goBack();
  await page.getByRole('searchbox').fill('الزاوية');
  await expect(first).toHaveCount(0);
  await expect(other).toBeVisible();
  await page.getByRole('searchbox').fill('03 000 001');
  await expect(first).toBeVisible();
  await expect(other).toHaveCount(0);
  await page.getByRole('searchbox').fill('ما في هيك');
  await expect(page.getByText('ما في محل هيك')).toBeVisible();
});

test('a payment makes a late account active, once, and the audit shows it', async ({
  page,
  admin,
  server,
  signUp,
}) => {
  const id = await idOf(await signUp({ account: 'محمصة الشرق', name: 'سامي', phone: '03 000 001' }));
  const plan = await newPlan(admin, 'عادي', [1_000, 500, 150]);
  await admin.send('PATCH', `/admin/accounts/${id}/subscription`, { planId: plan.id });
  await server.sql(`update subscriptions set trial_ends = now() - interval '3 days 1 hour'`);

  await signIn(page, '/admin/plans');
  await expect(page.getByText('متأخر 3 أيام')).toBeVisible();
  await page.getByRole('button', { name: 'سجّل دفعة' }).click();
  const sheet = page.getByRole('dialog');
  await expect(sheet.getByLabel('المبلغ')).toHaveValue('16.5');
  await sheet.getByRole('button', { name: '3 شهور' }).click();
  await expect(sheet.getByLabel('المبلغ')).toHaveValue('49.5');

  // the payment arrives and its answer is lost
  let sent = 0;
  await page.route('**/payments', async (route) => {
    if (route.request().method() !== 'POST' || ++sent > 1) return route.fallback();
    await route.fetch();
    await route.abort();
  });
  await sheet.getByRole('button', { name: 'سجّل الدفعة' }).click();
  await expect(sheet.getByRole('alert')).toBeVisible();
  await expect(sheet.getByLabel('المبلغ')).toBeDisabled(); // another amount would be another payment
  await sheet.getByRole('button', { name: 'جرّب كمان مرة' }).click();
  await expect(sheet).toHaveCount(0);
  await expect(toast(page)).toContainText('تسجّلت الدفعة');
  await expect(page.getByText('متأخر 3 أيام')).toHaveCount(0);

  await page.goto(`/admin/accounts/${id}`);
  await expect(card(page)).toContainText(/باقي (89|9\d) يوم/);
  await expect(card(page).getByText('$49.50')).toHaveCount(1);
  expect(await server.sql('select count(*) from payments')).toBe('1');

  await card(page).getByRole('button', { name: 'شوف سجل هالمحل' }).click();
  await expect(page.getByRole('main')).toContainText('دفعة');
  await expect(page.getByRole('main')).toContainText(/\$49\.50.? عن 3 شهور/);
  await expect(page.getByRole('main')).toContainText(ADMIN.name);
});

test('another plan and a discount change the amount, can be taken back, and the audit shows them', async ({
  page,
  admin,
  signUp,
}) => {
  const id = await idOf(await signUp({ account: 'مكتبة النور', name: 'ليلى', phone: '03 000 001' }));
  const small = await newPlan(admin, 'عادي', [1_000, 500, 150]);
  await newPlan(admin, 'كبير', [3_000, 1_000, 0]);
  await admin.send('PATCH', `/admin/accounts/${id}/subscription`, { planId: small.id });

  await signIn(page, `/admin/accounts/${id}`);
  await expect(card(page)).toContainText('$16.50');
  const change = () => card(page).getByRole('button', { name: 'غيّر الاشتراك' }).click();
  const sheet = page.getByRole('dialog');
  await change();
  await sheet.getByRole('button', { name: 'كبير' }).click();
  await sheet.getByRole('button', { name: 'احفظ' }).click();
  await expect(card(page)).toContainText('$40.00');
  await toast(page).getByRole('button', { name: 'تراجع' }).click();
  await expect(card(page)).toContainText('$16.50');

  await change();
  await sheet.getByLabel('الحسم').fill('50');
  await sheet.getByRole('button', { name: 'احفظ' }).click();
  await expect(sheet).toContainText('اكتب لأي يوم');
  const until = new Date(Date.now() + 40 * DAY).toISOString().slice(0, 10);
  await sheet.getByLabel('لأي يوم').fill(until);
  await sheet.getByRole('button', { name: 'احفظ' }).click();
  await expect(card(page)).toContainText('$8.25');
  await expect(card(page)).toContainText('50%');

  await place(page, 'السجل');
  const rows = page.getByRole('main');
  await expect(rows).toContainText('الخطة: كبير');
  await expect(rows).toContainText('الحسم: 50%');
});

test('makes a plan, changes its price, and sets the launch offer', async ({ page, admin, signUp }) => {
  const id = await idOf(await signUp({ account: 'فرن البركة', name: 'زياد', phone: '03 000 001' }));
  await signIn(page, '/admin/plans');
  const sheet = page.getByRole('dialog');
  await page.getByRole('button', { name: 'خطة جديدة' }).click();
  await sheet.getByRole('button', { name: 'احفظ' }).click();
  await expect(sheet).toContainText('اكتب الاسم');
  await sheet.getByLabel('الاسم').fill('عادي');
  await sheet.getByLabel('ثابت بالشهر').fill('10');
  await sheet.getByLabel('عن كل فرع').fill('٥');
  await sheet.getByLabel('عن كل شخص').fill('1.5');
  await sheet.getByRole('button', { name: 'احفظ' }).click();
  await expect(sheet).toHaveCount(0);
  const [plan] = await admin.get<{ id: string; perBranchCents: number }[]>('/admin/plans');
  expect(plan?.perBranchCents).toBe(500);
  await admin.send('PATCH', `/admin/accounts/${id}/subscription`, { planId: plan?.id });

  await page.getByRole('button', { name: /^عادي/ }).click();
  await sheet.getByLabel('ثابت بالشهر').fill('20');
  await sheet.getByRole('button', { name: 'احفظ' }).click();
  const total = page.locator('dl.mh-kpis > div').filter({ hasText: 'بالشهر' });
  await expect(total).toContainText('$26.50');

  await page.getByRole('button', { name: 'غيّر العرض' }).click();
  await sheet.getByLabel('كم محل').fill('100');
  await sheet.getByLabel('الحسم').fill('50');
  await sheet.getByLabel('كم شهر').fill('3');
  await sheet.getByRole('button', { name: 'احفظ' }).click();
  await expect(page.getByText('أول 100 محل')).toBeVisible();

  await admin.send('POST', `/admin/accounts/${id}/payments`, { amountCents: 1_000, months: 1, note: '' });
  await page.reload();
  await expect(page.getByText('1 من 100')).toBeVisible();
  await place(page, 'السجل');
  await expect(page.getByRole('main')).toContainText('عرض البداية');
});

test('stops an account, and takes it back', async ({ page, server, signUp }) => {
  await server.makeAdmin(ADMIN.name, ADMIN.phone);
  const owner = await signUp({ account: 'خضرة الأرض', name: 'ماهر', phone: '03 000 001' });
  await signIn(page, `/admin/accounts/${await idOf(owner)}`);
  await card(page).getByRole('button', { name: 'وقّف المحل' }).click();
  await expect(card(page)).toContainText('موقّف');
  await expect(owner.get('/me')).rejects.toThrow('401');
  await toast(page).getByRole('button', { name: 'تراجع' }).click();
  await expect(card(page).getByRole('button', { name: 'وقّف المحل' })).toBeVisible();
  await expect(card(page)).not.toContainText('موقّف');
});

test('says so when the server is away, keeps what is there, and tries again', async ({
  page,
  server,
  signUp,
}) => {
  await server.makeAdmin(ADMIN.name, ADMIN.phone);
  await signUp({ account: 'عطارة الجد', name: 'سعاد', phone: '03 000 001' });
  await signIn(page, '/admin/accounts');
  await expect(row(page, 'عطارة الجد')).toBeVisible();
  await server.stop();
  await row(page, 'عطارة الجد').getByText('عطارة الجد').click();
  await expect(card(page).getByRole('alert')).toContainText('ما في إنترنت');
  await server.start();
  await card(page).getByRole('button', { name: 'جرّب كمان مرة' }).click();
  await expect(card(page)).toContainText('03 000 001');
});
