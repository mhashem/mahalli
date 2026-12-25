import { randomUUID } from 'node:crypto';
import type { ShopEvent } from '../../src/domain/events.ts';
import { apply, expected, fold, type State } from '../../src/domain/state.ts';
import { dayEvents } from '../../test/screens/day.ts';
import { OWNER as BOSS, shopEvents } from '../../test/screens/shop.ts';
import { RANA } from '../../test/till/shop.ts';
import { addBranch, addTill, branchesOf, OWNER, sync } from '../owner/steps.ts';
import type { Caller } from '../server/test.ts';

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const HISTORY = 29;

/** It is 7 in the evening in one of the time zones of the world. There the shop is, so a picture shows a full day. */
export const eveningZone = (now = new Date()): string => {
  const off = 19 - now.getUTCHours();
  const east = off > 14 ? off - 24 : off;
  return `Etc/GMT${east > 0 ? '-' : '+'}${Math.abs(east)}`; // these names count to the west
};

/** The day of the design from 8 in the morning on, `back` days ago. The numbers of the invoices go on. */
function day(back: number, sales: number, lastNo: number): ShopEvent[] {
  const now = Date.now() - back * DAY;
  const open = now - 11 * HOUR;
  const all = dayEvents(sales, now);
  const step = (now - open) / (all.length + 1);
  return all.map((e, i) => {
    const at = Math.floor(open + (i + 1) * step);
    if (e.type !== 'sold') return { ...e, at };
    return { ...e, at, no: lastNo + e.no - 1000, saleId: `${back}-${e.saleId}` };
  });
}
/** An evening: what is over $100 goes to a supplier, and the drawer is counted and right. */
function evening(state: State, at: number): ShopEvent[] {
  const { u, l } = expected(state.drawer);
  const by = BOSS.id;
  const over = Math.max(0, u - 10_000);
  const bill = { name: 'شركة الألبان', amount: over };
  return [
    { type: 'supplierBilled', ...bill, id: '', at, by },
    { type: 'supplierPaid', ...bill, id: '', at, by },
    { type: 'shiftClosed', countedU: u - over, countedL: l, id: '', at, by },
  ];
}
/** A shop some weeks old. What is only once in the story, such as a payment of a debt, is of today. */
function story(sales: number): ShopEvent[] {
  const began = Date.now() - (HISTORY + 1) * DAY;
  // the server wrote the first one itself. A little more stands on the shelves than in the design, for a day's sales
  const goods = shopEvents()
    .slice(1)
    .map((e) => ({ ...e, at: began, ...(e.type === 'stockCounted' && { qty: e.qty + 3 }) }));
  // money to give back from, counted on the first morning
  const count = { type: 'shiftClosed', countedU: 10_000, countedL: 3_000_000 } as const;
  const all: ShopEvent[] = [...goods, { ...count, id: '', at: began, by: BOSS.id }];
  let state = fold(all);
  const add = (events: ShopEvent[]) => {
    all.push(...events);
    state = events.reduce(apply, state);
  };
  for (let back = HISTORY; back > 0; back--) {
    const events = day(back, Math.max(4, sales - 6 + ((back * 5) % 9)), state.lastNo);
    const often = (pay: string) => pay === 'usd' || pay === 'card' || (pay === 'lbp' && back % 5 === 0);
    add(events.filter((e) => e.type === 'sold' && often(e.pay)));
    add(evening(state, Date.now() - back * DAY));
  }
  const morning = Date.now() - 12 * HOUR;
  add(goods.filter((e) => e.type === 'stockCounted').map((e) => ({ ...e, at: morning })));
  add(day(0, sales, state.lastNo));
  return all;
}

/** With ids as the server wants them, and the people of the account in place of those of the design. */
const real = (events: ShopEvent[], ids: Map<string, string>) =>
  events.map((e) => ({ ...e, id: randomUUID(), by: ids.get(e.by) }));

/** Two branches with a month of sales. Gives the code of a till for each device. */
export async function fillShop(url: string, owner: Caller): Promise<[string, string]> {
  const { user } = await owner.get<{ user: { id: string } }>('/me');
  await owner.send('PATCH', `/users/${user.id}`, { pin: '1234' });
  const [first] = await branchesOf(owner);
  if (!first) throw new Error('a new account has a branch');
  const second = await addBranch(owner, 'جبيل');
  const cashier = { name: 'رنا', role: 'cashier', pin: '1234', branchIds: [first.id, second.id] };
  const rana = await owner.send<{ id: string }>('POST', '/users', cashier);
  const ids = new Map([
    [BOSS.id, user.id],
    [RANA.id, rana.id],
  ]);
  const fill = async (branch: string, sales: number) => {
    const token = await addTill(owner, branch);
    const events = real(story(sales), ids);
    for (let i = 0; i < events.length; i += 500) {
      const { rejected } = await sync(url, token, events.slice(i, i + 500));
      if (rejected.length > 0) throw new Error(JSON.stringify(rejected.slice(0, 3)));
    }
  };
  await fill(first.id, 22);
  await fill(second.id, 12);
  return [await addTill(owner, first.id, 'التابلت'), await addTill(owner, first.id, 'التلفون')];
}
export { OWNER };
