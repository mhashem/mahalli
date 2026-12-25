import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { ADMIN, expect, test, type Caller } from '../server/test.ts';
import { card, newPlan, place, signIn, title } from './steps.ts';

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
  expect(answers.filter(Boolean).length).toBeGreaterThan(20);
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
  const rows = page.locator('tbody tr, button.mh-row');
  await expect(rows).toHaveCount(50);
  const at = () => page.locator('main').evaluate((main) => main.scrollTop);
  await page.locator('main').evaluate((main) => main.scrollTo(0, 1500));
  await rows
    .nth(29)
    .getByRole('button')
    .or(rows.nth(29).and(page.locator('button')))
    .click();
  const before = await at();
  const both = (page.viewportSize()?.width ?? 0) >= 1240;
  expect(before === 0).toBe(!both);
  await card(page).getByRole('button', { name: 'رجوع' }).click();
  expect(await at()).toBeGreaterThan(1000);
  const more = page.getByRole('button', { name: 'كمان' });
  for (let shown = 100; shown <= 1000; shown += 50) {
    await more.click();
    await expect(rows).toHaveCount(shown);
  }
  await expect(more).toHaveCount(0);
  const names = (await rows.allTextContents()).map((text) => /محل رقم \d+/.exec(text)?.[0]);
  expect(new Set(names).size).toBe(1000);
});
