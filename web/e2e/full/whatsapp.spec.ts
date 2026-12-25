import { expect } from '@playwright/test';
import { busyShop, OWNER, plain, signIn } from '../owner/steps.ts';
import { test, write } from '../server/meta.ts';

test('1 by WhatsApp is the number of the portal, and someone else gets none', async ({
  page,
  server,
  signUp,
  sent,
}) => {
  const { first, second } = await busyShop(server.url, await signUp(OWNER));
  await signIn(page);
  await expect(page.locator('.mh-amount-hero')).toContainText('$8.75'); // 5 × 1.00 + 0.75, and 4 × 0.75
  await expect(page.getByRole('main')).toContainText('$5.75');

  expect(await write(server.url, '9613000001', '1')).toBe(200);
  await expect.poll(() => sent.length, { timeout: 15_000 }).toBe(1);
  expect(sent[0]?.to).toBe('9613000001');
  const answer = plain(sent[0]?.text?.body ?? '');
  for (const said of ['المجموع: $8.75', `${first.name}: $5.75`, `${second.name}: $3.00`])
    expect(answer).toContain(said);

  await write(server.url, '9613000099', '1');
  await expect.poll(() => sent.length, { timeout: 15_000 }).toBe(2);
  expect(sent[1]?.to).toBe('9613000099');
  expect(sent[1]?.text?.body).not.toMatch(/\$|الحمرا|جبيل/);
});
