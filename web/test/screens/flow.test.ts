import { describe, expect, it } from 'vitest';
import type { Item } from '../../src/domain/events.ts';
import { MAX_CENTS, refusal } from '../../src/domain/limits.ts';
import { change, covers, parseCents, parseNumber, toLira } from '../../src/domain/money.ts';
import { empty, fold, type State } from '../../src/domain/state.ts';
import * as flow from '../../src/till/sell/flow.ts';
import { newFlow, type Flow, type SoldEvent, type Step } from '../../src/till/sell/flow.ts';
import { shopEvents } from './shop.ts';

const shop = fold(shopEvents());
/** Bread twice, milk and labneh: $6.65, as the design shows. */
const full = ['bread', 'bread', 'milk', 'labneh'].reduce((f, id) => flow.add(shop, f, id).flow, newFlow());
const paying = flow.toPay(full).flow;
const soldFrom = (f: Flow): SoldEvent => {
  const body = flow.toSell(shop, f, 'cash');
  if (typeof body === 'string') throw new Error(body);
  return { ...body, id: 'e', at: 1, by: 'u' };
};

describe('the invoice', () => {
  it('adds and takes off', () => {
    expect(full.cart.qty).toEqual({ bread: 2, milk: 1, labneh: 1 });
    expect(flow.add(shop, full, 'milk', -1).flow.cart.qty).toEqual({ bread: 2, labneh: 1 });
    expect(flow.pieces(full)).toBe(4);
  });
  it('says when the shelf has no more, and keeps the invoice', () => {
    const three = [1, 2, 3].reduce((f) => flow.add(shop, f, 'tissue').flow, newFlow());
    const { flow: after, message } = flow.add(shop, three, 'tissue');
    expect(after).toBe(three);
    expect(message).toBe('ما بقي غير 3 من محارم');
  });
  it('holds one invoice and gives it back', () => {
    const aside = flow.hold(full).flow;
    expect(flow.isEmpty(aside)).toBe(true);
    const second = flow.add(shop, aside, 'cola').flow;
    expect(flow.hold(second)).toEqual({ flow: second, message: 'في فاتورة معلّقة قبلها' });
    const back = flow.hold(aside).flow;
    expect([back.cart, back.held]).toEqual([full.cart, null]);
  });
  it('starts a new one when an item is added after a sale', () => {
    const done = flow.finished(paying, soldFrom(paying)).flow;
    expect(flow.add(shop, done, 'cola').flow).toMatchObject({
      step: 'cart',
      cart: { qty: { cola: 1 } },
      done: null,
    });
  });
  it('loses an item that another till took out of the shop, and says so', () => {
    const less: State = { ...shop, items: shop.items.filter((i) => i.id !== 'milk') };
    const { flow: after, message } = flow.stillSold(less, paying);
    expect(after).toMatchObject({ step: 'cart', cart: { qty: { bread: 2, labneh: 1 } } });
    expect(message).toContain('انشال');
    expect(flow.stillSold(shop, paying)).toEqual({ flow: paying });
  });
  it('is finished when its sale is in the books already', () => {
    const sold = { ...soldFrom(paying), refunded: false };
    expect(flow.settled({ ...shop, sales: [sold] }, paying)).toMatchObject({ step: 'done', done: sold });
    expect(flow.settled(shop, paying)).toBe(paying);
  });
  it('goes back to the invoice, without the money, when an item is added while paying', () => {
    const given = flow.giveMore(shop, paying, { u: 1000 }).flow;
    expect(flow.add(shop, given, 'cola').flow).toMatchObject({ step: 'cart', paid: { u: 0, l: 0 } });
  });
});

describe('paying', () => {
  it('counts the exact amount when nothing is typed', () => {
    expect(flow.due(shop, paying)).toMatchObject({ total: 665, lira: 595000, enough: true, typed: false });
    expect(flow.toSell(shop, paying, 'cash')).toMatchObject({ pay: 'usd', paidU: 665, backU: 0, backL: 0 });
  });
  it('adds up dollars and lira and gives back what money.ts says', () => {
    const some = flow.giveMore(shop, paying, { u: 500 }).flow;
    expect(flow.due(shop, some)).toMatchObject({ enough: false, missing: 165 });
    expect(flow.toSell(shop, some, 'cash')).toBe('المبلغ ناقص');
    const paid = { u: 500, l: 200000 };
    const mixed = flow.giveMore(shop, some, { l: 200000 }).flow;
    const back = change(665, paid, 89500);
    expect(flow.due(shop, mixed)).toMatchObject({ enough: true, given: paid, back });
    expect(flow.toSell(shop, mixed, 'cash')).toMatchObject({ paidU: 500, paidL: 200000, backL: back.l });
  });
  it('keeps the id of the sale when the person presses again, and gives another to another invoice', () => {
    const id = paying.saleId;
    expect(id).toBeTruthy();
    expect(flow.toPay(flow.backToCart(paying).flow).flow.saleId).toBe(id);
    expect(flow.toPay(flow.add(shop, paying, 'cola').flow).flow.saleId).not.toBe(id);
  });
  it('opens the invoice again after an undo, ready to be put right', () => {
    const done = flow.finished(paying, soldFrom(paying)).flow;
    const again = flow.reopened(done, soldFrom(paying)).flow;
    expect(again).toMatchObject({ step: 'cart', cart: full.cart, saleId: null });
  });
  it('refuses an amount with a clear word, before anything is written', () => {
    const { flow: after, message } = flow.give(shop, paying, { u: MAX_CENTS + 1, l: 0 });
    expect(after).toBe(paying);
    expect(message).toBe('هالمبلغ أكبر من اللازم');
  });
});

/** mulberry32, so a failure can be run again */
function dice(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (from: number, to: number) => from + Math.floor(next() * (to - from + 1));
  return { int, pick: <T>(all: readonly T[]): T => all[int(0, all.length - 1)]! };
}
const PRICES = [0, 1, 75, 333, 99_999, 50_000_000, MAX_CENTS];
const STOCKS = [null, null, 0, 1, 5, 1_000_000];
const RATES = [1, 1500, 89_500, 89_999, 10_000_000];
const TYPED = [
  '0',
  '0.1',
  '5',
  '٥',
  '12.5',
  '6.65',
  '999999',
  '1000000',
  '1000000.01',
  '99999999999',
  '999999999999',
];

function randomShop(r: ReturnType<typeof dice>): State {
  const item = (i: number): Item => ({
    id: `i${i}`,
    name: `غرض ${i}`,
    cat: 'food',
    price: r.pick(PRICES),
    cost: 0,
    min: 0,
    barcode: '',
    stock: r.pick(STOCKS),
  });
  return {
    ...empty(),
    rate: r.pick(RATES),
    items: Array.from({ length: r.pick([1, 4, 9]) }, (_, i) => item(i)),
    customers: [{ id: 'c1', name: 'جورج', moves: [], balance: 0 }],
  };
}
function randomTap(r: ReturnType<typeof dice>, s: State, f: Flow): Step {
  const item = () => r.pick(s.items).id;
  const taps: (() => Step)[] = [
    () => flow.add(s, f, item()),
    () => flow.add(s, f, item(), r.pick([-1, 1, 12, 999_999])),
    () => flow.discount(s, f, r.pick([0, 5, 10])),
    () => flow.hold(f),
    () => flow.toPay(f),
    () => flow.giveMore(s, f, { u: r.pick([100, 500, 5000]) }),
    () => flow.giveMore(s, f, { l: r.pick([100_000, 1_000_000]) }),
    () => flow.giveExact(s, f),
    () =>
      flow.give(s, f, { u: parseCents(r.pick(TYPED)) ?? 0, l: Math.round(parseNumber(r.pick(TYPED)) ?? 0) }),
  ];
  return r.pick(taps)();
}

it('takes 500 different items and says what to do with the next', () => {
  const items = Array.from({ length: 501 }, (_, i) => ({ ...shop.items[0]!, id: `i${i}`, stock: null }));
  const s = { ...shop, items };
  const f = items.slice(0, 500).reduce((x, i) => flow.add(s, x, i.id).flow, newFlow());
  expect(typeof flow.toSell(s, f, 'cash')).toBe('object');
  expect(flow.add(s, f, 'i500')).toEqual({ flow: f, message: 'الفاتورة مليانة. قبّضها وبلّش وحدة جديدة.' });
});

const WAYS = ['cash', 'card', { customerId: 'c1' }] as const;
/** What the server would refuse among all that could be written now. */
const refused = (s: State, f: Flow): string[] =>
  WAYS.flatMap((how) => {
    const body = flow.toSell(s, f, how);
    return typeof body === 'string' ? [] : [refusal(body) ?? 'taken'];
  });
/** The numbers on the screen, against money.ts. What it lets the cashier finish can always be written. */
function checkDue(s: State, f: Flow): void {
  const { total, given, enough, back, lira, typed } = flow.due(s, f);
  expect(lira).toBe(toLira(total, s.rate));
  expect(enough).toBe(covers(total, given, s.rate));
  if (!enough || !typed) return;
  expect(back).toEqual(change(total, given, s.rate));
  if (!flow.isEmpty(f)) expect(typeof flow.toSell(s, f, 'cash')).toBe('object');
}
describe('whatever is tapped and typed', () => {
  it('writes only sales that the server takes, with the change of money.ts', () => {
    let written = 0;
    for (let seed = 1; seed <= 400; seed++) {
      const r = dice(seed);
      const s = randomShop(r);
      let f = newFlow();
      for (let i = 0; i < 40; i++) {
        f = randomTap(r, s, f).flow;
        const answers = refused(s, f);
        written += answers.length;
        expect(
          answers.filter((a) => a !== 'taken'),
          `seed ${seed}, tap ${i}`,
        ).toEqual([]);
        checkDue(s, f);
      }
    }
    expect(written).toBeGreaterThan(5000);
  });
});
