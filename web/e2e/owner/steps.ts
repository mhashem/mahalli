import { randomUUID } from 'node:crypto';
import type { Page } from '@playwright/test';
import jsqr from 'jsqr';
import { PASSWORD, type Caller } from '../server/test.ts';

export const OWNER = { account: 'ميني ماركت الضيعة', name: 'كريم', phone: '03 000 001' };
export const MANAGER = { name: 'هدى', phone: '03 000 002' };

export async function signIn(page: Page, phone = OWNER.phone, path = '/owner') {
  await page.goto(path);
  await fillSignIn(page, phone);
}
export async function fillSignIn(page: Page, phone = OWNER.phone, password = PASSWORD) {
  await page.getByLabel('رقم التلفون').fill(phone);
  await page.getByLabel('كلمة السر').fill(password);
  await tap(page, 'فوت');
}
export const tap = (page: Page, name: string | RegExp) =>
  page.getByRole('main').getByRole('button', { name }).click();
export const place = (page: Page, name: string) =>
  page
    .getByRole('navigation')
    .getByRole('button', { name: new RegExp(`^${name}`) })
    .click();
export const title = (page: Page, name: string | RegExp) => page.getByRole('heading', { level: 1, name });
export const toast = (page: Page) => page.locator('output.mh-toasts');
export const sheet = (page: Page) => page.getByRole('dialog');

export interface Branch {
  id: string;
  name: string;
}
export const branchesOf = (owner: Caller) => owner.get<Branch[]>('/branches');
export const addBranch = (owner: Caller, name: string) =>
  owner.send<Branch>('POST', '/branches', { name, area: name, rate: 89_500, openU: 0, openL: 0 });
export const addManager = (owner: Caller, branchIds: string[]) =>
  owner.send<{ id: string }>('POST', '/users', {
    ...MANAGER,
    role: 'manager',
    password: PASSWORD,
    pin: '4321',
    branchIds,
  });

interface Synced {
  people: { name: string }[];
  rejected: unknown[];
  branch: { name: string };
}
/** What a till does with its token, without its screens. */
export async function sync(url: string, token: string, events: object[] = []): Promise<Synced> {
  const r = await fetch(`${url}/api/v1/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
    body: JSON.stringify({ events, after: 0, afterMark: null, pending: 0, version: '1.0' }),
  });
  if (!r.ok) throw new Error(`sync: ${r.status} ${await r.text()}`);
  return (await r.json()) as Synced;
}
/** Adds a till to a branch without the browser, and gives its token. */
export const addTill = async (owner: Caller, branch: string, name = 'الكاسة') =>
  (await owner.send<{ token: string }>('POST', `/branches/${branch}/devices`, { name })).token;

const DAY = 24 * 60 * 60 * 1000;
interface Sold {
  by: string;
  no: number;
  name: string;
  qty: number;
  price: number;
  daysAgo?: number;
  debt?: boolean;
}
/** One sale of one item, with a third of its price as profit. On the customer's name when it is a debt. */
export function sold({ by, no, name, qty, price, daysAgo = 0, debt = false }: Sold): object {
  const total = qty * price;
  const paid = { paidU: debt ? 0 : total, paidL: 0, backU: 0, backL: 0 };
  return {
    id: randomUUID(),
    at: Date.now() - daysAgo * DAY,
    by,
    type: 'sold',
    saleId: `s${no}`,
    no,
    lines: [{ itemId: name, name, qty, price, cost: Math.round((price * 2) / 3) }],
    discount: 0,
    total,
    rate: 89_500,
    pay: debt ? 'debt' : 'usd',
    customerId: debt ? 'c1' : null,
    ...paid,
  };
}
export const event = (by: string, body: object, daysAgo = 0): object => ({
  id: randomUUID(),
  at: Date.now() - daysAgo * DAY,
  by,
  ...body,
});

/** Two branches with a till each, sales over a month, and one thing of each kind that needs a look. */
export async function busyShop(url: string, owner: Caller) {
  const { user } = await owner.get<{ user: { id: string } }>('/me');
  const by = user.id;
  const first = (await branchesOf(owner))[0]!;
  const second = await addBranch(owner, 'جبيل');
  const milk = { id: 'حليب', name: 'حليب', cat: 'dairy', price: 185, cost: 120, min: 5, barcode: '' };
  const { rejected } = await sync(url, await addTill(owner, first.id), [
    event(by, { type: 'customerSaved', customerId: 'c1', name: 'أبو حسن' }, 30),
    event(by, { type: 'itemSaved', item: milk }, 30),
    event(by, { type: 'stockCounted', itemId: 'حليب', qty: 4 }, 29),
    sold({ by, no: 1, name: 'خبز عربي', qty: 3, price: 665, daysAgo: 25, debt: true }),
    sold({ by, no: 2, name: 'خبز عربي', qty: 2, price: 100, daysAgo: 3 }),
    sold({ by, no: 3, name: 'قهوة', qty: 1, price: 1_250, daysAgo: 1 }),
    event(by, { type: 'shiftClosed', countedU: 0, countedL: 0 }, 0.9),
    sold({ by, no: 4, name: 'خبز عربي', qty: 5, price: 100 }),
    sold({ by, no: 5, name: 'مي', qty: 1, price: 75 }),
    event(by, { type: 'spent', kind: 'كهربا', amount: 300 }),
  ]);
  if (rejected.length > 0) throw new Error(JSON.stringify(rejected));
  await sync(url, await addTill(owner, second.id), [sold({ by, no: 1, name: 'مي', qty: 4, price: 75 })]);
  return { by, first, second };
}

// the package is an old one: node and TypeScript do not agree on where its function is
const readCode = (jsqr as unknown as { default?: typeof jsqr }).default ?? jsqr;

/** What the camera of another device reads */
export async function readQr(page: Page): Promise<string | undefined> {
  const image = await page.getByRole('img', { name: 'كود الكاسة' }).evaluate(async (svg) => {
    const picture = new Image();
    picture.src = `data:image/svg+xml,${encodeURIComponent(new XMLSerializer().serializeToString(svg))}`;
    await picture.decode();
    const canvas = Object.assign(document.createElement('canvas'), { width: 400, height: 400 });
    const pen = canvas.getContext('2d')!;
    pen.drawImage(picture, 0, 0, 400, 400);
    return [...pen.getImageData(0, 0, 400, 400).data];
  });
  return readCode(Uint8ClampedArray.from(image), 400, 400)?.data;
}

/** Without the marks that keep an amount from left to right */
export const plain = (text: string) => text.replace(/[\u2066-\u2069]/g, '');
/** The numbers over a report, in their order */
export const kpis = async (page: Page) =>
  (await page.locator('dl.mh-kpis > div').allInnerTexts()).map(
    (t) => plain(t).split('\n').filter(Boolean)[1],
  );
