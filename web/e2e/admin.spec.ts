import type { Page } from '@playwright/test';
import { AxeBuilder } from '@axe-core/playwright';
import { ADMIN, expect, PASSWORD, test, type Caller } from './server/test.ts';

const DAY = 24 * 60 * 60 * 1000;

async function signIn(page: Page, path = '/admin') {
  await page.goto(path);
  await page.getByLabel('رقم التلفون').fill(ADMIN.phone);
  await page.getByLabel('كلمة السر').fill(PASSWORD);
  await page.getByRole('button', { name: 'فوت' }).click();
}
const place = (page: Page, name: string) =>
  page
    .getByRole('navigation')
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();
const title = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name });
const toast = (page: Page) => page.locator('output.mh-toasts');
/** The card of the chosen account, beside the list or in its place */
const card = (page: Page) => page.getByRole('region', { name: 'المحل', exact: true });
/** A row of the list, a table's or a phone's */
const row = (page: Page, name: string) => page.locator('tr, button.mh-row').filter({ hasText: name });

const newPlan = (admin: Caller, name: string, prices: [number, number, number]) => {
  const [baseCents, perBranchCents, perUserCents] = prices;
  return admin.send<{ id: string }>('POST', '/admin/plans', {
    name,
    baseCents,
    perBranchCents,
    perUserCents,
  });
};
const idOf = async (owner: Caller) => (await owner.get<{ account: { id: string } }>('/me')).account.id;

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

/** Every page and sheet of the admin, one after the other. */
async function walk(page: Page, account: string, look: (where: string) => Promise<void>) {
  const open = async (path: string, heading: string | RegExp) => {
    await page.goto(path);
    await expect(title(page, heading)).toBeVisible();
    await expect(page.getByText('عم نجيب المعلومات')).toHaveCount(0);
    await look(path);
  };
  const sheet = async (button: string | RegExp) => {
    await page.getByRole('main').getByRole('button', { name: button }).first().click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.waitForFunction(() => document.getAnimations().length === 0);
    await look(String(button));
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  };
  await open('/admin', /نور/);
  await open('/admin/accounts', 'المحلات');
  await open(`/admin/accounts/${account}`, 'المحلات');
  await sheet('سجّل دفعة');
  await sheet('غيّر الاشتراك');
  await open('/admin/plans', 'الاشتراكات');
  await sheet('خطة جديدة');
  await sheet('غيّر العرض');
  await open('/admin/audit', 'السجل');
  await open(`/admin/audit?account=${account}`, 'السجل');
}

/** A late shop with a till, a payment, and events that hold `SECRET` in every amount and `سر-المحل` in every name. */
const SECRET = 7_654_321;
async function busyShop(server: { sql: (s: string) => Promise<string> }, admin: Caller, owner: Caller) {
  const { account, branches, user } = await owner.get<{
    account: { id: string };
    branches: [{ id: string }];
    user: { id: string };
  }>('/me');
  const branch = branches[0].id;
  await owner.send('POST', `/branches/${branch}/devices`, { name: 'صندوق 1' });
  const plan = await newPlan(admin, 'عادي', [1_000, 500, 150]);
  await admin.send('PATCH', `/admin/accounts/${account.id}/subscription`, { planId: plan.id });
  await admin.send('POST', `/admin/accounts/${account.id}/payments`, {
    amountCents: 1_650,
    months: 1,
    note: 'كاش',
  });
  const line = { itemId: 'x', name: 'سر-المحل', qty: 1, price: SECRET, cost: SECRET };
  const sale = { type: 'sold', saleId: 's', lines: [line], total: SECRET, pay: 'cash', u: SECRET, l: 0 };
  const item = { type: 'itemSaved', item: { id: 'x', name: 'سر-المحل', price: SECRET } };
  for (const [n, body] of [sale, item].entries())
    await server.sql(
      `insert into events (branch_id, seq, id, at, by_user, body)
       values ('${branch}', ${100 + n}, gen_random_uuid(), now(), '${user.id}', '${JSON.stringify(body)}')`,
    );
  await server.sql(`update subscriptions set trial_ends = now() - interval '40 days', paid_until = now() - interval '2 days';
    update devices set last_seen_at = now() - interval '30 hours', pending = 46, version = '1.4'`);
  return account.id;
}

const clean = (text: string) => {
  expect(text).not.toContain('سر-المحل');
  // whatever way it is written: 76,543.21 or 7654321
  expect(text.replace(/[,.٬٫\s]/g, '')).not.toContain(String(SECRET));
};

test('no page shows what a shop sells', async ({ page, admin, server, signUp }) => {
  const owner = await signUp({ account: 'ملحمة السلام', name: 'سامي', phone: '03 000 001' });
  const account = await busyShop(server, admin, owner);
  const answers: string[] = [];
  page.on('response', async (r) => {
    if (r.url().includes('/api/')) answers.push(await r.text().catch(() => ''));
  });
  await signIn(page);
  await expect(title(page, /نور/)).toBeVisible();
  let seen = 0;
  await walk(page, account, async () => {
    const text = await page.locator('body').innerText();
    expect(text.length).toBeGreaterThan(40);
    clean(text);
    seen++;
  });
  expect(seen).toBe(10);
  expect(answers.length).toBeGreaterThan(10);
  answers.forEach(clean);
});

test('axe finds nothing, everything can be tapped, and nothing hangs over the side', async ({
  page,
  admin,
  server,
  signUp,
}) => {
  const owner = await signUp({ account: 'ملحمة السلام', name: 'سامي', phone: '03 000 001' });
  const account = await busyShop(server, admin, owner);
  const faults = async (where: string) => {
    const { violations } = await new AxeBuilder({ page }).analyze();
    expect(
      violations.map((v) => [v.id, v.nodes.map((n) => n.html)]),
      where,
    ).toEqual([]);
    const small = await page.locator('button, input, a[href]').evaluateAll((all) =>
      all
        .filter((x) => x.checkVisibility())
        .map((x) => ({ name: x.textContent, box: x.getBoundingClientRect() }))
        .filter(({ box }) => box.width < 48 || box.height < 48)
        .map(({ name, box }) => `${name}: ${box.width}x${box.height}`),
    );
    expect(small, where).toEqual([]);
    const over = await page.evaluate(() => {
      const main = document.querySelector('main');
      return [document.documentElement, main].map((x) => (x ? x.scrollWidth - x.clientWidth : 0));
    });
    expect(over, where).toEqual([0, 0]);
  };
  await page.goto('/admin');
  await expect(page.getByLabel('كلمة السر')).toBeVisible();
  await faults('sign in');
  await signIn(page);
  await expect(title(page, /نور/)).toBeVisible();
  await walk(page, account, faults);
});

test('1,000 accounts: the list opens in under 300 ms, and its pages hold each once', async ({
  page,
  server,
}) => {
  await server.makeAdmin(ADMIN.name, ADMIN.phone);
  await server.sql(`
    insert into accounts (name, created_at) select 'محل رقم ' || n, now() - n * interval '1 hour' from generate_series(1, 1000) n;
    insert into subscriptions (account_id, trial_ends) select id, now() + interval '9 days' from accounts;
    insert into branches (account_id, name, area) select id, 'فرع ' || n, 'بيروت' from accounts, generate_series(1, 2) n;
    insert into users (account_id, name, role, phone, password_hash)
      select id, 'صاحب المحل', 'owner', '+9613' || (100000 + row_number() over ()), 'x' from accounts;
    insert into devices (branch_id, name, number, token_hash, last_seen_at) select id, 'صندوق', 1, sha256(id::text::bytea), now() from branches;
    analyze`);
  await signIn(page);
  await expect(title(page, /نور/)).toBeVisible();
  /** From the tap until the rows are drawn */
  const open = () =>
    page.evaluate(
      () =>
        new Promise<number>((done) => {
          const button = [...document.querySelectorAll('nav button')].find((b) =>
            b.textContent?.includes('المحلات'),
          );
          const start = performance.now();
          const look = () =>
            document.querySelector('main')?.textContent?.includes('محل رقم 1')
              ? requestAnimationFrame(() => done(performance.now() - start))
              : requestAnimationFrame(look);
          (button as HTMLButtonElement).click();
          look();
        }),
    );
  const times: number[] = [];
  for (let n = 0; n < 5; n++) {
    times.push(await open());
    await place(page, 'نظرة عامة');
    await expect(title(page, /نور/)).toBeVisible();
  }
  const middle = times.toSorted((a, b) => a - b)[2] ?? Infinity;
  test.info().annotations.push({ type: 'ms', description: times.map(Math.round).join(' ') });
  expect(middle).toBeLessThan(300);

  await place(page, 'المحلات');
  const names = page.locator('main').getByText(/^محل رقم \d+$/);
  await expect(names).toHaveCount(50);
  const more = page.getByRole('button', { name: 'كمان' });
  for (let shown = 100; shown <= 1000; shown += 50) {
    await more.click();
    await expect(names).toHaveCount(shown);
  }
  await expect(more).toHaveCount(0);
  expect(new Set(await names.allTextContents()).size).toBe(1000);
});
