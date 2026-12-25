import { expect, test } from '../server/test.ts';
import { faults } from './faults.ts';
import { addManager, branchesOf, MANAGER, OWNER, signIn, title, toast } from './steps.ts';

const CARD = 'ملخص اليوم على واتساب';
interface Choice {
  hour: number | null;
}

test('without WhatsApp the card is not there', async ({ page, signUp }) => {
  await signUp(OWNER);
  const asked = page.waitForResponse('**/api/v1/me/summary');
  await signIn(page, OWNER.phone, '/owner/account');
  expect((await asked).status()).toBe(404);
  await expect(title(page, 'حسابي')).toBeVisible();
  await expect(page.getByText(CARD)).toHaveCount(0);
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test.describe('with WhatsApp', () => {
  test.use({ whatsapp: true });

  test('choose the hour, write to us, and the wait note goes away', async ({
    page,
    meta,
    server,
    signUp,
  }) => {
    const owner = await signUp(OWNER);
    await signIn(page, OWNER.phone, '/owner/account');
    const hour = page.getByLabel('أي ساعة نبعتلك ياه؟');
    await expect(hour).toHaveValue('');
    const write = page.getByRole('link', { name: 'افتح واتساب' });
    await expect(write).toHaveCount(0);

    await hour.selectOption({ label: '9 المسا' });
    await expect(toast(page)).toContainText('9 المسا');
    expect((await owner.get<Choice>('/me/summary')).hour).toBe(21);
    await expect(page.getByText('باقي خطوة')).toBeVisible();
    await expect(write).toHaveAttribute(
      'href',
      `https://wa.me/9611000000?text=${encodeURIComponent('مرحبا')}`,
    );
    await faults(page, '/summary-waiting');

    await meta.write(server.url, '9613000001', 'مرحبا');
    await expect(write).toHaveCount(0, { timeout: 15_000 });
    await expect(page.getByText('كل شي جاهز')).toBeVisible();
    await expect.poll(() => meta.sentTo).toEqual(['9613000001']); // the menu, so they see that it works
    await faults(page, '/summary-ready');

    await hour.selectOption({ label: 'ما بدي ياه' });
    await expect(toast(page)).toContainText('ما منبعتلك');
    expect((await owner.get<Choice>('/me/summary')).hour).toBeNull();
    await toast(page).getByRole('button', { name: 'تراجع' }).click();
    await expect(hour).toHaveValue('21');
    await expect.poll(async () => (await owner.get<Choice>('/me/summary')).hour).toBe(21);
  });

  test('a manager chooses their own hour', async ({ page, signUp }) => {
    const owner = await signUp(OWNER);
    await addManager(owner, [(await branchesOf(owner))[0]!.id]);
    await signIn(page, MANAGER.phone, '/owner/account');
    await page.getByLabel('أي ساعة نبعتلك ياه؟').selectOption({ label: '8 الصبح' });
    await expect(page.getByText('باقي خطوة')).toBeVisible();
    expect((await owner.get<Choice>('/me/summary')).hour).toBeNull();
  });
});
