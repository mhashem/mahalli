import { AxeBuilder } from '@axe-core/playwright';
import type { Page } from '@playwright/test';
import { expect, test } from '../server/test.ts';
import {
  addBranch,
  addManager,
  addTill,
  busyShop,
  OWNER,
  sheet,
  signIn,
  sold,
  sync,
  title,
} from './steps.ts';

const PICTURES = process.env.PICTURES;
/** Where to look at the screens: `PICTURES=/tmp/owner npx playwright test e2e/owner/every-page.spec.ts` */
const picture = async (page: Page, where: string) => {
  if (!PICTURES) return;
  const name = where.replace(/[^\p{L}\d]+/gu, '-');
  await page.screenshot({ path: `${PICTURES}/${page.viewportSize()?.width}${name}.png` });
};

async function faults(page: Page, where: string, axe = true) {
  await expect(page.getByText('عم نجيب المعلومات')).toHaveCount(0);
  await page.waitForFunction(() => document.getAnimations().length === 0);
  await picture(page, where);
  const { violations } = axe ? await new AxeBuilder({ page }).analyze() : { violations: [] };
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
}

/** The two projects are a phone and a tablet on its side; these are the widths between and over them. */
const sizes = (page: Page) =>
  (page.viewportSize()?.width ?? 0) < 820
    ? [null, { width: 360, height: 700 }]
    : [null, { width: 820, height: 1180 }, { width: 1600, height: 900 }];

test('before signing in: axe finds nothing, and everything can be tapped', async ({ page }) => {
  test.setTimeout(120_000);
  for (const size of sizes(page)) {
    if (size) await page.setViewportSize(size);
    await page.goto('/owner');
    await expect(page.getByLabel('كلمة السر')).toBeVisible();
    await faults(page, '/signin', !size);
    for (const [step, label] of [
      ['1', 'اسم المحل'],
      ['2', 'سعر الدولار بالليرة'],
      ['3', 'اسمك'],
    ] as const) {
      await page.goto('/owner/signup');
      if (step !== '1') {
        await page.getByLabel('اسم المحل').fill('دكان الزاوية');
        await page.getByLabel('وين المحل؟').fill('الحمرا');
        await page.getByRole('button', { name: 'كمّل' }).click();
      }
      if (step === '3') await page.getByRole('button', { name: 'كمّل' }).click();
      await expect(page.getByLabel(label)).toBeVisible();
      await faults(page, `/signup-${step}`, !size);
    }
  }
});

test('axe finds nothing, everything can be tapped, and nothing hangs over the side', async ({
  page,
  server,
  signUp,
}) => {
  test.setTimeout(120_000);
  const owner = await signUp(OWNER);
  const { first, second } = await busyShop(server.url, owner);
  const manager = await addManager(owner, [first.id]);
  await server.sql(
    `update devices set last_seen_at = now() - interval '30 hours' where branch_id = '${second.id}'`,
  );
  await signIn(page);
  await expect(page.getByText('بعنا اليوم')).toBeVisible();
  let axe = true;
  const open = async (path: string, heading: string | RegExp) => {
    await page.goto(path);
    await expect(title(page, heading)).toBeVisible();
    await faults(page, path.replace(first.id, 'id').replace(manager.id, 'id'), axe);
  };
  const look = async (button: string | RegExp) => {
    await page.getByRole('main').getByRole('button', { name: button }).first().click();
    await expect(sheet(page)).toBeVisible();
    await faults(page, `/sheet ${button}`, axe);
    await page.keyboard.press('Escape');
    await expect(sheet(page)).toHaveCount(0);
  };
  for (const size of sizes(page)) {
    if (size) await page.setViewportSize(size);
    axe = !size; // it is slow, and the colours and names are the same at every width
    await open('/owner', 'بعنا اليوم');
    await open('/owner/reports?range=30', 'التقارير');
    await open('/owner/reports?range=days', 'التقارير');
    await open('/owner/branches', 'الفروع');
    await look('فرع جديد');
    await open(`/owner/branches/${first.id}`, first.name);
    await look(/الكاسة/);
    await look('غيّر الاسم');
    await open(`/owner/branches/${first.id}/till`, 'اربط الكاسة');
    await open('/owner/people', 'الموظفين');
    await look('موظف جديد');
    await open(`/owner/people/${manager.id}`, 'هدى');
    await look('غيّر المعلومات');
    await look('رقم سرّي جديد');
    await open('/owner/account', 'حسابي');
    await look('غيّر كلمة السر');
  }
  await page.goto(`/owner/branches/${first.id}/till`);
  await page.getByRole('button', { name: 'طلّع الكود' }).click();
  await expect(page.getByRole('img', { name: 'كود الكاسة' })).toBeVisible();
  await faults(page, '/code');
});

/** Cards with text over their side: it may hang out where the page does not walk. */
const hanging = () =>
  [...document.querySelectorAll('.mh-card, .mh-chart, .mh-row, dialog')].filter(
    (x) => x.scrollWidth > x.clientWidth,
  ).length;
test('names of 80 letters without a space stay in their place', async ({ page, server, signUp }) => {
  const long = 'ميني_ماركت_الضيعة_'.repeat(5).slice(0, 80);
  const owner = await signUp({ ...OWNER, account: long, name: long });
  const { user } = await owner.get<{ user: { id: string } }>('/me');
  const { id } = await addBranch(owner, long);
  const sale = sold({ by: user.id, no: 1, name: 'خبز', qty: 2, price: 1_250 });
  const { rejected } = await sync(server.url, await addTill(owner, id, long), [sale]);
  expect(rejected).toEqual([]); // so that a long name stands next to an amount
  await signIn(page);
  await expect(page.getByText('بعنا اليوم')).toBeVisible();
  const all = ['', '/reports', '/branches', `/branches/${id}`, `/branches/${id}/till`, '/people'];
  for (const path of [...all, `/people/${user.id}`, '/account']) {
    await page.goto(`/owner${path}`);
    await expect(page.getByRole('main').getByText(long).first()).toBeVisible();
    await faults(page, `/long${path.replace(id, 'id').replace(user.id, 'id')}`, false);
    expect(await page.evaluate(hanging), path).toBe(0);
  }
  await page.goto('/owner/branches');
  await page.getByRole('button', { name: 'فرع جديد' }).click();
  await faults(page, '/long-sheet', false);
  expect(await page.evaluate(hanging)).toBe(0);
});
