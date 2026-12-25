import { describe, expect, it } from 'vitest';
import type { Body, ShopEvent } from '../src/domain/events.ts';
import { refusal } from '../src/domain/limits.ts';
import { toLira, usd, worth } from '../src/domain/money.ts';
import { inDollars, liraOf, pay, spend } from '../src/domain/payment.ts';
import { report, toCsv } from '../src/domain/report.ts';
import { expected, fold, lastUndoable } from '../src/domain/state.ts';

const RATE = 89_500;
const NOW = new Date(2026, 0, 5, 12).getTime();
const shop = (...bodies: Body[]) => {
  const opened = { type: 'branchOpened', name: 'محل', rate: RATE, openU: 10_000, openL: 3_000_000 } as const;
  const customer = { type: 'customerSaved', customerId: 'c1', name: 'أبو حسن' } as const;
  const all = [opened, customer, ...bodies];
  const events = all.map((body, i) => ({ ...body, id: `e${i}`, at: NOW - 1000 + i, by: 'u' }));
  expect(events.map((e) => refusal(e))).toEqual(events.map(() => null));
  return { events: events as ShopEvent[], state: fold(events) };
};
const before = (owedU: number, owedL = 0): Body => {
  const amount = worth({ u: owedU, l: owedL }, RATE);
  return { type: 'debtBefore', customerId: 'c1', amount, owedU, owedL, rate: RATE };
};
const paid = (due: number, u: number, l: number, rate = RATE): Body => {
  const payment = pay(due, { u, l }, rate);
  return { type: 'debtPaid', customerId: 'c1', ...payment };
};

describe('paying a debt', () => {
  it('in lira, at its rounded price, leaves nothing over, for any debt and rate', () => {
    for (const rate of [15_000, 89_500, 89_999, 100_000])
      for (let due = 1; due < 3000; due += 7)
        expect(pay(due, { u: 0, l: toLira(due, rate) }, rate)).toMatchObject({
          amount: due,
          notes: { backU: 0, backL: 0 },
        });
  });
  it('moves the drawer by the notes and nothing else', () => {
    const { state } = shop(before(1230), paid(1230, 0, 500_000), paid(671, 200, 0));
    expect(state.customers[0]?.balance).toBe(1230 - 559 - 200);
    expect(expected(state.drawer)).toEqual({ u: 10_200, l: 3_500_000 });
  });
  it('with more than is owed takes only what is owed, and says what goes back', () => {
    const { state } = shop(before(1230), paid(1230, 2000, 0));
    expect(state.customers[0]?.balance).toBe(0);
    expect(expected(state.drawer)).toEqual({ u: 10_000 + 2000 - 700, l: 3_000_000 - 63_000 });
  });
  it('is not touched by a rate that changes later, and every move keeps its own', () => {
    const { state } = shop(
      before(1000),
      paid(1000, 0, 447_500),
      { type: 'rateSet', rate: 100_000 },
      paid(500, 0, 200_000, 100_000),
    );
    const { balance, moves } = state.customers[0]!;
    expect(balance).toBe(1000 - 500 - 200);
    expect(moves.map((m) => [m.amount, m.rate, liraOf(m.amount, m.rate)])).toEqual([
      [1000, 89_500, 895_000],
      [-500, 89_500, -448_000],
      [-200, 100_000, -200_000],
    ]);
  });
});

it('a debt from before is not a sale and does not touch the drawer', () => {
  const { state } = shop(before(0, 1_000_000));
  expect(state.customers[0]).toMatchObject({ balance: 1117, moves: [{ text: 'من قبل', rate: RATE }] });
  expect(expected(state.drawer)).toEqual({ u: 10_000, l: 3_000_000 });
  expect(report(state, 'day', NOW)).toMatchObject({ sales: 0, profit: 0, spent: 0, count: 0 });
});

it('an expense and a supplier in lira count in dollars, and the lira leave the drawer', () => {
  const { state } = shop(
    { type: 'spent', kind: 'كهربا', ...spend({ u: 0, l: 500_000 }, RATE) },
    { type: 'supplierBilled', name: 'الفرن', amount: 1000, rate: RATE },
    { type: 'supplierPaid', name: 'الفرن', ...pay(1000, { u: 0, l: 895_000 }, RATE) },
  );
  expect(report(state, 'day', NOW).spent).toBe(559);
  expect(state.suppliers).toEqual([{ name: 'الفرن', owed: 0 }]);
  expect(expected(state.drawer)).toEqual({ u: 10_000, l: 3_000_000 - 500_000 - 895_000 });
});

it('cash taken out has its own line in the report and in the closing, and lowers no profit', () => {
  const took = { type: 'cashTaken', tookU: 5000, tookL: 1_000_000, note: '', rate: RATE } as const;
  const { state } = shop(took, { type: 'shiftClosed', countedU: 5000, countedL: 2_000_000 });
  expect(report(state, 'day', NOW)).toMatchObject({ spent: 0, profit: 0, taken: { u: 5000, l: 1_000_000 } });
  const right = { expectedU: 5000, expectedL: 2_000_000, countedU: 5000, countedL: 2_000_000 };
  expect(state.shifts).toMatchObject([{ ...right, takenU: 5000, takenL: 1_000_000 }]);
  expect(state.drawer).toMatchObject({ takenU: 0, takenL: 0 });
});

it.each<Body>([
  before(1000),
  paid(500, 500, 0),
  { type: 'spent', kind: 'x', ...spend(inDollars(100), RATE) },
  { type: 'supplierPaid', name: 'x', ...pay(100, inDollars(100), RATE) },
  { type: 'cashTaken', tookU: 100, tookL: 0, note: '', rate: RATE },
])('$type can be taken back, and then nothing of it is left', (body) => {
  const { events } = shop(body);
  const last = events.at(-1)!;
  expect(lastUndoable(events)).toBe(last);
  const back = { type: 'undone', eventId: last.id, id: 'back', at: NOW, by: 'u' } as const;
  expect(fold([...events, back])).toEqual(shop().state);
});

it('the file for Excel has the total of an invoice in lira too, at its own rate', () => {
  const lines = [{ itemId: 'i', name: 'n', qty: 1, price: 665, cost: 0 }];
  const none = { discount: 0, customerId: null, paidL: 0, backU: 0, backL: 0 };
  const sale = { type: 'sold', saleId: 's', no: 1001, lines, total: 665, rate: RATE, pay: 'usd' } as const;
  const { state } = shop({ ...sale, ...none, paidU: 665 }, { type: 'rateSet', rate: 100_000 });
  const [head, row] = toCsv(state, report(state, 'day', NOW)).split('\r\n');
  expect(head).toContain('سعر الصرف,المجموع بالليرة');
  expect(row).toMatch(/6\.65,89500,595000,$/);
});

it('no price is ever minus nothing', () => {
  expect(Object.is(liraOf(-1, 15_000), 0)).toBe(true);
  expect(usd(-5)).toContain('-$0.05');
});
