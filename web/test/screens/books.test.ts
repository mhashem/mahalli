import { describe, expect, it } from 'vitest';
import { usd } from '../../src/domain/money.ts';
import { report } from '../../src/domain/report.ts';
import { fold } from '../../src/domain/state.ts';
import { pay, inDollars } from '../../src/domain/payment.ts';
import { debtors, KEYS, outside } from '../../src/till/debts/debts.ts';
import { drawerRows, gap, gapText, seesNumbers, shortage, takenText } from '../../src/till/drawer/count.ts';
import { suppliersFirst, today } from '../../src/till/expenses/expenses.ts';
import { giveBack, invoices } from '../../src/till/invoices/list.ts';
import { kpis, lists } from '../../src/till/reports/view.ts';
import { dayEvents, midnight } from './day.ts';
import { shopEvents } from './shop.ts';

const now = Date.now();
const shop = fold([...shopEvents(), ...dayEvents(10, now)]);
const nameOf = (id: string) => (id === 'u-rana' ? 'رنا' : 'صاحب المحل');

describe('invoices', () => {
  it('come newest first and are found by the start of their number, in any digits', () => {
    expect(
      invoices(shop.sales, '')
        .map((s) => s.no)
        .slice(0, 2),
    ).toEqual([1010, 1009]);
    expect(invoices(shop.sales, ' ١٠٠٣').map((s) => s.no)).toEqual([1003]);
    expect(invoices(shop.sales, '100')).toHaveLength(9);
    expect(invoices(shop.sales, '55')).toEqual([]);
    expect(invoices(shop.sales, 'خبز')).toEqual([]);
  });
  const sale = shop.sales[0]!;
  const back = (of: Partial<typeof sale>, balance = 0) =>
    giveBack({ ...sale, total: 665, ...of }, 'أبو حسن', balance);
  it('say that a debt that was paid already stays as credit, and how much', () => {
    const debt = { pay: 'debt', paidU: 0, backU: 0, backL: 0 } as const;
    expect(back(debt, -410)).toMatch(/صار إلو .*\$4\.10.* عنّا/);
    expect(back(debt, 0)).not.toContain('إلو');
  });
  it('say what goes back to the customer, so that the drawer is right after it', () => {
    expect(back({ pay: 'usd', paidU: 665, paidL: 0, backU: 0, backL: 0 })).toContain(usd(665));
    const mixed = back({ pay: 'usd', paidU: 1000, paidL: 0, backU: 300, backL: 31_000 });
    expect(mixed).toMatch(/رجّعلو .*\$7.*خود منو .*31,000/);
    expect(back({ pay: 'debt', paidU: 0, backU: 0, backL: 0 })).toContain('أبو حسن');
    expect(back({ pay: 'card', paidU: 0, backU: 0, backL: 0 })).toContain('البطاقة');
  });
});

describe('debts', () => {
  it('add up what customers owe, and show the biggest first', () => {
    const owed = shop.customers.reduce((t, c) => t + Math.max(0, c.balance), 0);
    expect(owed).toBeGreaterThan(0);
    expect(outside(shop.customers)).toBe(owed);
    const all = debtors(shop.customers, '');
    expect(all[0]!.balance).toBeGreaterThanOrEqual(all[1]!.balance);
    expect(debtors(shop.customers, 'ابو').map((c) => c.name)).toEqual(['أبو حسن']);
  });
  it('someone who paid too much does not lower what the others owe', () =>
    expect(outside([{ id: 'a', name: 'a', moves: [], balance: -500 }, ...shop.customers])).toBe(
      outside(shop.customers),
    ));
  it('a key never takes more than the debt', () => {
    const paid = [...KEYS, 1200].map((u) => pay(1200, inDollars(u), 89500));
    expect(paid.map((p) => p.amount)).toEqual([500, 1000, 1200, 1200]);
    expect(paid.map((p) => p.notes.backU)).toEqual([0, 0, 800, 0]);
  });
});

describe('expenses', () => {
  it('of today are not those of yesterday', () => {
    const old = { kind: 'إيجار', amount: 9900, at: midnight(now) - 1, rate: 89500 };
    expect(today([old, ...shop.spent], now)).toMatchObject({
      sum: 1700,
      rows: [{ kind: 'توصيل' }, { kind: 'كهربا' }],
    });
  });
  it('are in lira what they were on their day, not what the rate of today makes of them', () => {
    const spent = [1000, 2000].map((rate) => ({ kind: 'مي', amount: 100, at: now, rate: rate * 100 }));
    expect(today(spent, now)).toMatchObject({ sum: 200, lira: 300_000 });
  });
  it('suppliers who wait for money come first', () =>
    expect(suppliersFirst([{ name: 'الفرن', owed: 0, moves: [] }, ...shop.suppliers]).at(-1)?.name).toBe(
      'الفرن',
    ));
});

describe('the drawer', () => {
  const shift = { at: 1, by: 'u', expectedU: 1000, expectedL: 5000, countedU: 500, countedL: 8000 };
  it('says what is missing and what is too much', () => {
    expect(gap(shift)).toEqual({ u: -500, l: 3000 });
    expect(gapText(gap(shift))).toMatch(/^ناقص .*\$5\.00.*، زايد .*3,000/);
    expect(gapText({ u: 0, l: 0 })).toBe('');
  });
  const options = { print: false, cashierDiscount: true, blindCount: true };
  it('hides its numbers from a cashier who counts blind, and from nobody else', () => {
    expect(seesNumbers('cashier', options)).toBe(false);
    expect(seesNumbers('cashier', { ...options, blindCount: false })).toBe(true);
    expect(seesNumbers('manager', options)).toBe(true);
    expect(seesNumbers('owner', options)).toBe(true);
  });
  it('has rows that add up to what must be in it', () => {
    const none = { debtsL: 0, outL: 0, takenU: 0, takenL: 0 };
    const drawer = { openU: 100, openL: 1000, salesU: 50, salesL: 500, debtsU: 20, outU: 30 };
    expect(drawerRows({ ...drawer, ...none }).at(-1)?.value).toBe(`${usd(140)} و\u20661,500\u2069 ل.ل`);
    const moved = { debtsL: 5000, outL: 2000, takenU: 40, takenL: 1000 };
    const rows = drawerRows({ ...drawer, ...moved });
    expect(rows.at(-1)?.value).toBe(`${usd(100)} و\u20663,500\u2069 ل.ل`);
    expect(rows.find((r) => r.label === 'سحب من الصندوق')?.value).toBe(`${usd(-40)} و\u2066-1,000\u2069 ل.ل`);
  });
  it('says how much is short in the notes that go out, and never of the other currency', () => {
    const there = { u: 4200, l: -2000 };
    expect(shortage(there, { u: 50_000, l: 0 })).toEqual({ u: 45_800, l: 0 });
    expect(shortage(there, { u: 4200, l: 0 })).toEqual({ u: 0, l: 0 });
    expect(shortage(there, { u: 0, l: 1000 })).toEqual({ u: 0, l: 3000 });
    expect(shortage({ u: 0, l: 0 }, { u: -500, l: 0 })).toEqual({ u: 0, l: 0 });
  });
  it('a closed shift says what was taken out of it', () => {
    expect(takenText({ takenU: 5000, takenL: 2_000_000 })).toBe('\u2066$50\u2069 و\u20662,000,000\u2069 ل.ل');
    expect(takenText({ takenU: 0, takenL: 0 })).toBe('');
  });
});

describe('the report', () => {
  const r = report(shop, 'day', now);
  it('shows the figures of domain/report and nothing worked out again', () =>
    expect(kpis(r).map((k) => k.value)).toEqual([
      usd(r.sales),
      usd(r.profit),
      usd(r.spent),
      String(r.count),
      usd(r.average),
    ]));
  it('names people, and says what the shelf is worth without counting below zero', () => {
    const items = [...shop.items, { ...shop.items[0]!, id: 'short', stock: -5, cost: 100 }];
    const [pays, sellers, goods] = lists(r, { ...shop, items }, nameOf);
    expect(pays?.rows).toHaveLength(4);
    expect(sellers?.rows.map((x) => x.label).toSorted()).toEqual(['رنا', 'صاحب المحل']);
    const worth = shop.items.reduce((t, i) => t + (i.stock ?? 0) * i.cost, 0);
    expect(goods?.rows[0]?.value).toBe(usd(worth));
  });
});
