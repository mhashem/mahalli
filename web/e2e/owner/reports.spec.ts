import { readFile } from 'node:fs/promises';
import type { Page } from '@playwright/test';
import { expect, test, type Caller } from '../server/test.ts';
import { busyShop, OWNER, signIn, title } from './steps.ts';

interface Summary {
  from: string;
  to: string;
  sales: number;
  profit: number;
  spent: number;
  count: number;
  average: number;
  days: { day: string; sales: number }[];
  pay: { sales: number }[];
  top: { name: string; qty: number; sales: number }[];
}
const dollars = (cents: number) =>
  `$${(cents / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const plain = (text: string) => text.replace(/[\u2066-\u2069]/g, '');
const kpis = async (page: Page) =>
  (await page.locator('dl.mh-kpis > div').allInnerTexts()).map(
    (t) => plain(t).split('\n').filter(Boolean)[1],
  );
/** The sum of the table behind the chart */
const chart = async (page: Page) => {
  const cells = await page.locator('.mh-chart table td').allTextContents();
  return cells.reduce((sum, c) => sum + Math.round(Number(plain(c).replace(/[$,]/g, '')) * 100), 0);
};
const same = async (page: Page, s: Summary) => {
  await expect
    .poll(() => kpis(page))
    .toEqual([dollars(s.sales), dollars(s.profit), String(s.count), dollars(s.average), dollars(s.spent)]);
  await expect.poll(() => chart(page)).toBe(s.sales);
};

async function shop(owner: Caller, url: string) {
  const { first, second } = await busyShop(url, owner);
  const all = await owner.get<Summary>('/reports/summary');
  expect(all.sales).toBeGreaterThan(0);
  return { first, second, all };
}
const shift = (day: string, by: number) =>
  new Date(Date.parse(day) + by * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

test('numbers equal the api for each range and branch, with a table behind the chart', async ({
  page,
  server,
  signUp,
}) => {
  const owner = await signUp(OWNER);
  const { second, all } = await shop(owner, server.url);
  const summary = (query: string) => owner.get<Summary>(`/reports/summary?${query}`);
  const today = all.to;
  await signIn(page, OWNER.phone, '/owner/reports');
  await same(page, all);
  const range = async (name: string, from: string, to = today) => {
    await page.getByRole('button', { name, exact: true }).click();
    const now = await summary(`from=${from}&to=${to}`);
    await same(page, now);
    return now;
  };
  await range('مبارح', shift(today, -1), shift(today, -1));
  await range('7 أيام', shift(today, -6));
  const month = await range('30 يوم', shift(today, -29));
  expect(month.sales).toBeGreaterThan(all.sales);
  for (const { name } of month.top)
    await expect(page.getByRole('listitem').filter({ hasText: name }).first()).toBeVisible();

  await page.getByRole('button', { name: 'جبيل', exact: true }).click();
  await same(page, await summary(`from=${shift(today, -29)}&to=${today}&branch=${second.id}`));
  await page.reload(); // the choice is in the address
  await same(page, await summary(`from=${shift(today, -29)}&to=${today}&branch=${second.id}`));

  await page.getByRole('button', { name: 'كل الفروع' }).click();
  await page.getByRole('button', { name: 'غير أيام' }).click();
  await page.getByLabel('من', { exact: true }).fill(shift(today, -3));
  await page.getByLabel('لحد', { exact: true }).fill(shift(today, -1));
  await same(page, await summary(`from=${shift(today, -3)}&to=${shift(today, -1)}`));
});

test('the invoices, and the same as a file that ends with their sum', async ({ page, server, signUp }) => {
  const owner = await signUp(OWNER);
  await shop(owner, server.url);
  await signIn(page, OWNER.phone, '/owner/reports?range=30');
  await expect(title(page, 'التقارير')).toBeVisible();
  await expect(page.getByText('أبو حسن')).toBeVisible();
  const link = page.getByRole('link', { name: /نزّل/ });
  const [file] = await Promise.all([page.waitForEvent('download'), link.click()]);
  const rows = (await readFile(await file.path(), 'utf8')).trim().split('\n');
  expect(rows).toHaveLength(1 + 6 + 1);
  const { from, to } = await owner.get<Summary>('/reports/summary');
  const { sales } = await owner.get<Summary>(`/reports/summary?from=${shift(from, -29)}&to=${to}`);
  expect(rows.at(-1)).toContain((sales / 100).toFixed(2));
});

test('today over all branches and what needs a look are on the first page', async ({
  page,
  server,
  signUp,
}) => {
  const owner = await signUp(OWNER);
  const { all, second } = await shop(owner, server.url);
  await server.sql(
    `update devices set last_seen_at = now() - interval '30 hours' where branch_id = '${second.id}'`,
  );
  const { counts, items } = await owner.get<{
    counts: Record<string, number>;
    items: { text: string }[];
  }>('/reports/attention');
  expect(Object.values(counts)).toEqual([1, 1, 1, 1]);
  await signIn(page);
  await expect(page.locator('.mh-amount-hero')).toContainText(dollars(all.sales));
  for (const { text } of items) await expect(page.getByText(text)).toBeVisible();
  await page.getByRole('button', { name: 'مبارح' }).click();
  await expect(page.locator('.mh-amount-hero')).toContainText('$12.50');
  await page.getByRole('main').getByRole('button', { name: /^جبيل/ }).click();
  await expect(title(page, 'جبيل')).toBeVisible();
});
