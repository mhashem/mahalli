import type { Page } from '@playwright/test';
import { ADMIN, PASSWORD, type Caller } from '../server/test.ts';

export async function signIn(page: Page, path = '/admin') {
  await page.goto(path);
  await page.getByLabel('رقم التلفون').fill(ADMIN.phone);
  await page.getByLabel('كلمة السر').fill(PASSWORD);
  await page.getByRole('button', { name: 'فوت' }).click();
}
export const place = (page: Page, name: string) =>
  page
    .getByRole('navigation')
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();
export const title = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name });
export const toast = (page: Page) => page.locator('output.mh-toasts');
/** The card of the chosen account, beside the list or in its place */
export const card = (page: Page) => page.getByRole('region', { name: 'المحل', exact: true });
/** A row of the list, a table's or a phone's */
export const row = (page: Page, name: string) => page.locator('tr, button.mh-row').filter({ hasText: name });

export const newPlan = (admin: Caller, name: string, prices: [number, number, number]) => {
  const [baseCents, perBranchCents, perUserCents] = prices;
  return admin.send<{ id: string }>('POST', '/admin/plans', {
    name,
    baseCents,
    perBranchCents,
    perUserCents,
  });
};
export const idOf = async (owner: Caller) => (await owner.get<{ account: { id: string } }>('/me')).account.id;
