import { describe, expect, it } from 'vitest';
import type { Body, ItemInfo, ShopEvent } from '../src/domain/events.ts';
import { change, covers, parseCents, parseNumber, toLira } from '../src/domain/money.ts';
import { report, toCsv } from '../src/domain/report.ts';
import { addToCart, cartTotal, newCart, sell, type Method } from '../src/domain/sale.ts';
import { apply, empty, expected, fold, isLow, lastUndoable } from '../src/domain/state.ts';

const RATE = 89500,
  NOW = new Date(2026, 11, 24, 15, 0).getTime();
const item = (id: string, price: number, cost = 0): ItemInfo => ({
  id,
  name: id,
  cat: 'food',
  price,
  cost,
  min: 5,
  barcode: '',
});

/** A shop you can talk to: each step sees the state the step before it left. */
function shop() {
  const log: ShopEvent[] = [];
  const add = (b: Body, at = NOW) => {
    const e = { ...b, id: `e${log.length}`, at, by: 'رنا' } as ShopEvent;
    log.push(e);
    return e;
  };
  add({ type: 'branchOpened', name: 'محل', rate: RATE, openU: 10000, openL: 3_000_000 });
  add({ type: 'itemSaved', item: item('bread', 75, 60) });
  add({ type: 'stockCounted', itemId: 'bread', qty: 30 });
  add({ type: 'itemSaved', item: item('milk', 190, 155) });
  add({ type: 'stockCounted', itemId: 'milk', qty: 7 });
  add({ type: 'itemSaved', item: item('gum', 50) });
  add({ type: 'customerSaved', customerId: 'c1', name: 'أبو حسن' });
  const buy = (
    qty: Record<string, number>,
    m: Method = { kind: 'cash', paid: { u: 2000, l: 0 } },
    discount = 0,
    at = NOW,
  ) => add(sell(fold(log), { ...newCart(), qty, discount }, m, `s${log.length}`), at);
  return {
    log,
    add,
    buy,
    get s() {
      return fold(log);
    },
  };
}

describe('money (POS-04, BR-08)', () => {
  it('gives whole dollars back and the rest in lira to the nearest thousand', () =>
    expect(change(665, { u: 1000, l: 0 }, RATE)).toEqual({ u: 300, l: 31000 }));
  it('takes the rounded lira price as full payment, with nothing back', () => {
    for (let c = 1; c <= 5000; c++) {
      const l = toLira(c, RATE);
      expect(covers(c, { u: 0, l }, RATE)).toBe(true);
      expect(change(c, { u: 0, l }, RATE)).toEqual({ u: 0, l: 0 });
    }
  });
  it('takes both currencies together', () => {
    expect(covers(665, { u: 500, l: 148000 }, RATE)).toBe(true);
    expect(covers(665, { u: 500, l: 100000 }, RATE)).toBe(false);
  });
  it('never gives back more than it should, beyond lira rounding', () => {
    for (let due = 5; due < 3000; due += 37)
      for (const u of [500, 1000, 5000])
        if (u >= due) {
          const b = change(due, { u, l: 0 }, RATE);
          expect(Math.abs(b.u + (b.l * 100) / RATE - (u - due))).toBeLessThan(0.6);
        }
  });
  it('reads what people type', () => {
    expect(parseCents('1,5')).toBe(150);
    expect(parseCents('٢٫٧٥')).toBe(275);
    expect(parseNumber('3,000,000')).toBe(3000000);
    expect(parseCents('')).toBeNull();
    expect(parseCents('-4')).toBeNull();
    expect(parseCents('1,500')).toBe(150_000);
    for (const unclear of ['1.500', '16.505', '١٫٥٠٠']) expect(parseCents(unclear)).toBeNull();
  });
});

describe('selling', () => {
  it('never puts more in the invoice than the shelf holds, unless it was never counted (POS-01)', () => {
    const { s } = shop();
    expect(addToCart(s, newCart(), 'milk', 50).qty.milk).toBe(7);
    expect(addToCart(s, newCart(), 'gum', 50).qty.gum).toBe(50);
    expect(addToCart(s, addToCart(s, newCart(), 'milk', 1), 'milk', -1).qty).toEqual({});
  });
  it('takes the discount to the cent (POS-02)', () => {
    const { s } = shop();
    expect(cartTotal(s, { ...newCart(), qty: { bread: 1, milk: 1 }, discount: 5 })).toBe(252);
  });
  it('refuses short cash, an empty invoice and an unknown debtor', () => {
    const x = shop();
    expect(() => x.buy({ milk: 1 }, { kind: 'cash', paid: { u: 100, l: 0 } })).toThrow('ناقص');
    expect(() => x.buy({})).toThrow('فاضية');
    expect(() => x.buy({ milk: 1 }, { kind: 'debt', customerId: 'zz' })).toThrow('الزبون');
  });
  it('moves the shelf and the drawer', () => {
    const x = shop();
    x.buy({ bread: 2, milk: 1 });
    expect(x.s.items.map((i) => i.stock)).toEqual([28, 6, null]);
    expect(expected(x.s.drawer)).toEqual({ u: 10000 + 2000 - 1600, l: 3_000_000 - toLira(60, RATE) });
  });
  it('puts a debt on the customer and not in the drawer (POS-05, POS-11)', () => {
    const x = shop();
    x.buy({ milk: 2 }, { kind: 'debt', customerId: 'c1' });
    expect(x.s.customers[0]!.balance).toBe(380);
    expect(expected(x.s.drawer).u).toBe(10000);
    x.add({ type: 'debtPaid', customerId: 'c1', amount: 100 });
    const c = x.s.customers[0]!;
    expect(c.balance).toBe(280);
    expect(c.balance).toBe(c.moves.reduce((t, m) => t + m.amount, 0));
    expect(expected(x.s.drawer).u).toBe(10100);
  });
  it('keeps old invoices as they were when the rate changes (BR-08)', () => {
    const x = shop();
    x.buy({ milk: 1 });
    x.add({ type: 'rateSet', rate: 100000 });
    x.buy({ milk: 1 });
    expect(x.s.sales.map((v) => v.rate)).toEqual([RATE, 100000]);
  });
});

describe('taking things back', () => {
  it('refunds once: shelf, drawer and debt return to where they were (POS-07)', () => {
    for (const m of [undefined, { kind: 'card' }, { kind: 'debt', customerId: 'c1' }] as (
      Method | undefined
    )[]) {
      const x = shop(),
        before = x.s;
      const e = x.buy({ bread: 3 }, m);
      const saleId = e.type === 'sold' ? e.saleId : '';
      x.add({ type: 'refunded', saleId });
      x.add({ type: 'refunded', saleId });
      expect(x.s.items).toEqual(before.items);
      expect(expected(x.s.drawer)).toEqual(expected(before.drawer));
      expect(x.s.customers[0]!.balance).toBe(0);
      expect(report(x.s, 'day', NOW).sales).toBe(0);
    }
  });
  it('undoes the last thing only, and never gives its number again', () => {
    const x = shop(),
      before = x.s,
      e = x.buy({ bread: 3 });
    expect(lastUndoable(x.log)).toBe(e);
    x.add({ type: 'undone', eventId: e.id });
    expect({ ...x.s, lastNo: 0 }).toEqual({ ...before, lastNo: 0 });
    expect(lastUndoable(x.log)).toBeNull();
    const n = x.buy({ bread: 1 });
    expect(n.type === 'sold' && n.no).toBe(1002);
  });
});

const totalOf = (a: { value: number }[]) => a.reduce((n, b) => n + b.value, 0);

describe('stock, drawer and reports', () => {
  it('keeps the count when an item is edited after a sale on another till', () => {
    const x = shop();
    x.add({ type: 'itemSaved', item: item('bread', 80, 60) });
    expect(x.s.items.find((i) => i.id === 'bread')).toMatchObject({ price: 80, stock: 30 });
  });
  it('adds up a year of a busy shop quickly, and gives the same as one at a time', () => {
    const x = shop();
    const log = [...x.log];
    const line = { itemId: 'bread', name: 'bread', qty: 1, price: 75, cost: 60 };
    for (let i = 0; i < 60_000; i++)
      log.push({
        type: 'sold',
        id: `y${i}`,
        at: NOW,
        by: 'u',
        saleId: `y${i}`,
        no: 2000 + i,
        lines: [line],
        discount: 0,
        total: 75,
        rate: 89500,
        pay: 'usd',
        customerId: null,
        paidU: 75,
        paidL: 0,
        backU: 0,
        backL: 0,
      });
    const start = performance.now();
    const s = fold(log);
    expect(performance.now() - start).toBeLessThan(1000);
    expect(s.sales).toHaveLength(x.s.sales.length + 60_000);
    expect(log.slice(0, 200).reduce(apply, empty())).toEqual(fold(log.slice(0, 200)));
  });
  it('warns at the limit (POS-10)', () => {
    const x = shop();
    expect(x.s.items.filter(isLow)).toEqual([]);
    x.buy({ milk: 2 });
    expect(x.s.items.filter(isLow).map((i) => i.id)).toEqual(['milk']);
  });
  it('starts the next shift from what was counted, each currency on its own (POS-13)', () => {
    const x = shop();
    x.buy({ milk: 1 });
    x.add({ type: 'spent', kind: 'كهربا', amount: 500 });
    const e = expected(x.s.drawer);
    x.add({ type: 'shiftClosed', countedU: e.u - 300, countedL: e.l });
    const h = x.s.shifts[0]!;
    expect([h.countedU - h.expectedU, h.countedL - h.expectedL]).toEqual([-300, 0]);
    expect(expected(x.s.drawer)).toEqual({ u: e.u - 300, l: e.l });
  });
  it('takes supplier payments out of the drawer (POS-12)', () => {
    const x = shop();
    x.add({ type: 'supplierBilled', name: 'الفرن', amount: 4000 });
    x.add({ type: 'supplierPaid', name: 'الفرن', amount: 1500 });
    expect(x.s.suppliers[0]!.owed).toBe(2500);
    expect(expected(x.s.drawer).u).toBe(8500);
  });
  it('adds up the same way in every part of a report (POS-14)', () => {
    const x = shop(),
      day = 86400000;
    x.buy({ bread: 2 });
    x.buy({ milk: 1 }, { kind: 'card' }, 10);
    x.buy({ gum: 4 }, undefined, 0, NOW - 2 * day);
    x.buy({ gum: 1 }, undefined, 0, NOW - 9 * day);
    for (const [p, total] of [
      ['day', 321],
      ['week', 521],
      ['month', 571],
    ] as const) {
      const r = report(x.s, p, NOW);
      expect(r.sales).toBe(total);
      expect([totalOf(r.bars), totalOf(r.byPay), totalOf(r.byUser)]).toEqual([total, total, total]);
    }
    expect(report(x.s, 'day', NOW).profit).toBe(321 - 120 - 155);
  });
  it('writes a file Excel cannot run (POS-15)', () => {
    const x = shop();
    x.log.forEach((e) => {
      e.by = '=1+1';
    });
    x.buy({ bread: 1 });
    x.log.at(-1)!.by = '=1+1';
    const f = toCsv(x.s, report(x.s, 'day', NOW));
    expect(f.startsWith('\ufeff')).toBe(true);
    expect(f).toContain("'=1+1");
    expect(f).toContain('0.75');
  });
});

it('counts an event once, however many times it arrives (BR-04)', () => {
  const x = shop();
  x.buy({ bread: 2 });
  expect(fold([...x.log, ...x.log])).toEqual(x.s);
});
