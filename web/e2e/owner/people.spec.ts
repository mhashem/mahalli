import { expect, PASSWORD, test } from '../server/test.ts';
import {
  addBranch,
  addManager,
  addTill,
  branchesOf,
  busyShop,
  MANAGER,
  OWNER,
  place,
  sheet,
  signIn,
  sync,
  tap,
  title,
  toast,
} from './steps.ts';

test('a manager sees only their branches, and no users page', async ({ page, server, signUp }) => {
  const owner = await signUp(OWNER);
  const { first, second } = await busyShop(server.url, owner);
  await addManager(owner, [second.id]);
  await signIn(page, MANAGER.phone);
  await expect(page.getByText('بعنا اليوم')).toBeVisible();
  await expect(page.getByRole('main')).toContainText('$3.00'); // 4 × 0.75, and nothing of the other branch
  await expect(page.getByRole('navigation').getByRole('button', { name: 'الموظفين' })).toHaveCount(0);

  await place(page, 'الفروع');
  await expect(page.getByRole('button', { name: /جبيل/ })).toBeVisible();
  await expect(page.getByText(first.name)).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'فرع جديد' })).toHaveCount(0);

  await page.goto('/owner/people');
  await expect(page.getByText('بعنا اليوم')).toBeVisible();
  await page.goto(`/owner/branches/${first.id}`);
  await expect(page.getByText('ما لقينا هالفرع')).toBeVisible();
  await page.goto('/owner/reports?range=month');
  await expect(page.getByText('$3.00').first()).toBeVisible();
  await expect(page.getByText(first.name)).toHaveCount(0);

  // they add a till to their own branch
  await page.goto(`/owner/branches/${second.id}/till`);
  await tap(page, 'طلّع الكود');
  await expect(page.getByRole('link', { name: 'افتح الكاسة هون' })).toBeVisible();
});

test('give and take a branch, and the list of people on its till follows', async ({
  page,
  server,
  signUp,
}) => {
  const owner = await signUp(OWNER);
  const [first] = await branchesOf(owner);
  const second = await addBranch(owner, 'جبيل');
  const token = await addTill(owner, second.id);
  const there = async () => (await sync(server.url, token)).people.map((p) => p.name);
  await signIn(page, OWNER.phone, '/owner/people');

  await tap(page, 'موظف جديد');
  await sheet(page).getByLabel('الاسم').fill('رنا');
  await sheet(page).getByRole('switch', { name: first?.name }).click();
  await sheet(page).getByLabel('الرقم السرّي').fill('12');
  await sheet(page).getByRole('button', { name: 'زيد الموظف' }).click();
  await expect(sheet(page).getByLabel('الرقم السرّي')).toHaveAccessibleDescription(/4 أرقام/);
  await sheet(page).getByLabel('الرقم السرّي').fill('1234');
  await sheet(page).getByRole('button', { name: 'زيد الموظف' }).click();
  await expect(title(page, 'رنا')).toBeVisible();
  expect(await there()).toEqual([]);

  const reaches = page.getByRole('switch', { name: 'جبيل' });
  await reaches.click();
  await expect(toast(page)).toContainText('جبيل');
  await expect(reaches).toBeChecked();
  expect(await there()).toEqual(['رنا']);
  await reaches.click();
  await expect(reaches).not.toBeChecked();
  await expect.poll(there).toEqual([]);
  await toast(page).getByRole('button', { name: 'تراجع' }).click();
  await expect(reaches).toBeChecked();
  await expect.poll(there).toEqual(['رنا']);

  await page.getByRole('switch', { name: 'بعدو بالشغل' }).click();
  await expect(toast(page)).toContainText('رنا');
  await expect.poll(there).toEqual([]);
});

test('a cashier becomes a manager who can sign in, and gets a new PIN', async ({ page, guest, signUp }) => {
  const owner = await signUp(OWNER);
  const [first] = await branchesOf(owner);
  const cashier = { name: 'رنا', role: 'cashier', pin: '1234', branchIds: [first?.id] };
  const { id } = await owner.send<{ id: string }>('POST', '/users', cashier);
  await signIn(page, OWNER.phone, '/owner/people');
  await page.getByRole('button', { name: /رنا/ }).click();
  await tap(page, 'رقم سرّي جديد');
  await sheet(page).getByLabel('الرقم السرّي').fill('٩٨٧٦');
  await sheet(page).getByRole('button', { name: 'احفظ' }).click();
  await expect(toast(page)).toContainText('الرقم السرّي');

  await tap(page, 'غيّر المعلومات');
  await sheet(page).getByRole('button', { name: 'مدير' }).click();
  await sheet(page).getByLabel('رقم التلفون').fill(MANAGER.phone);
  await sheet(page).getByLabel('كلمة السر').fill(PASSWORD);
  await sheet(page).getByRole('button', { name: 'احفظ' }).click();
  await expect(sheet(page)).toHaveCount(0);
  await expect(page.getByRole('main')).toContainText('مدير');
  const rana = await guest();
  const me = await rana.send<{ user: { id: string } }>('POST', '/login', {
    phone: MANAGER.phone,
    password: PASSWORD,
  });
  expect(me.user.id).toBe(id);
});

test('the only owner cannot turn themselves into a cashier', async ({ page, signUp }) => {
  await signUp(OWNER);
  await signIn(page, OWNER.phone, '/owner/people');
  await page.getByRole('button', { name: new RegExp(OWNER.name) }).click();
  await expect(page.getByRole('switch', { name: 'بعدو بالشغل' })).toHaveCount(0);
  await expect(page.getByText('بيوصل لكل الفروع')).toBeVisible();
});
