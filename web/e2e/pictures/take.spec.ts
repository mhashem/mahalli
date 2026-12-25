import { mkdir } from 'node:fs/promises';
import type { Browser, Page } from '@playwright/test';
import { signIn as adminIn } from '../admin/steps.ts';
import { signIn as ownerIn } from '../owner/steps.ts';
import { button, fill, goTo, openInvoice } from '../screens/site.ts';
import { ADMIN, expect, test } from '../server/test.ts';
import { PHONE, start, TABLET } from '../full/steps.ts';
import { eveningZone, fillShop, OWNER } from './shop.ts';

const FOLDER = '../docs/screens';
const zone = eveningZone();
process.env.TZ = zone; // the days of the made up sales are those of the shop

/** Small enough for a repository, and sharp enough to read */
const open = async (browser: Browser, kind: typeof PHONE | typeof TABLET) => {
  const deviceScaleFactor = kind === PHONE ? 2 : 1.25;
  return (await browser.newContext({ ...kind, deviceScaleFactor, timezoneId: zone })).newPage();
};
async function take(page: Page, name: string) {
  await expect(page.getByRole('main')).toContainText(/./); // its code may still be on the way
  await expect(page.getByText('عم نجيب المعلومات')).toHaveCount(0);
  await expect(page.locator('output.mh-toasts')).toBeEmpty({ timeout: 15_000 });
  await page.evaluate(() => document.fonts.ready.then(() => {}));
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  await page.screenshot({ path: `${FOLDER}/${name}.jpg`, type: 'jpeg', quality: 72 });
}
async function enroll(page: Page, token: string) {
  await page.goto(`/#enroll=${token}`);
  await button(page, 'بعدين').click();
}

test('the pictures of docs/screens.md', async ({ browser, server, signUp }) => {
  test.setTimeout(300_000);
  await mkdir(FOLDER, { recursive: true });
  const owner = await signUp(OWNER);
  await signUp({ account: 'ملحمة السلام', name: 'سامي', phone: '03 000 005' });
  await signUp({ account: 'محمصة الشرق', name: 'هدى', phone: '03 000 006' });
  await server.sql(
    `alter table branches alter column timezone set default '${zone}'; update branches set timezone = '${zone}'`,
  );
  const [forTablet, forPhone] = await fillShop(server.url, owner);

  const tablet = await open(browser, TABLET);
  await enroll(tablet, forTablet);
  await start(tablet, OWNER.name, '1234');
  await fill(tablet);
  await take(tablet, 'tablet-sell');
  await button(tablet, 'قبض').click();
  await button(tablet, '$10').click();
  await take(tablet, 'tablet-pay');
  await button(tablet, 'تمّت البيعة').click();
  for (const [name, file] of [
    ['بضاعة', 'stock'],
    ['الدفتر', 'debts'],
    ['تقارير', 'reports'],
  ] as const) {
    await goTo(tablet, name);
    await take(tablet, `tablet-${file}`);
  }

  const phone = await open(browser, PHONE);
  await enroll(phone, forPhone);
  await expect(button(phone, OWNER.name)).toBeVisible();
  await take(phone, 'phone-lock');
  await start(phone, OWNER.name, '1234');
  await fill(phone);
  await take(phone, 'phone-sell');
  await openInvoice(phone);
  await take(phone, 'phone-invoice');
  await goTo(phone, 'الصندوق');
  await take(phone, 'phone-drawer');

  const boss = await open(browser, PHONE);
  await ownerIn(boss);
  await expect(boss.locator('.mh-amount-hero')).toBeVisible();
  await take(boss, 'phone-owner');
  const desk = await open(browser, TABLET);
  await ownerIn(desk, OWNER.phone, '/owner/reports?range=30');
  await expect(desk.locator('dl.mh-kpis')).toBeVisible();
  await take(desk, 'tablet-owner-reports');
  await server.makeAdmin(ADMIN.name, ADMIN.phone);
  const platform = await open(browser, TABLET);
  await adminIn(platform, '/admin/accounts');
  await platform.getByText(OWNER.account).first().click();
  await expect(platform.getByRole('region', { name: 'المحل', exact: true })).toContainText('الحمرا');
  await take(platform, 'tablet-admin');
});
