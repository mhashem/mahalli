import { change, covers, toLira, type Cash, type Cents } from './money.ts';
import type { Body, Line, Pay } from './events.ts';
import type { State } from './state.ts';

export interface Cart {
  qty: Record<string, number>;
  discount: number;
  customerId: string | null;
}
export const newCart = (): Cart => ({ qty: {}, discount: 0, customerId: null });

export const cartLines = (s: State, c: Cart): Line[] =>
  s.items.flatMap((i) => {
    const qty = c.qty[i.id];
    return qty ? [{ itemId: i.id, name: i.name, qty, price: i.price, cost: i.cost }] : [];
  });
export const cartTotal = (s: State, c: Cart): Cents =>
  Math.round((cartLines(s, c).reduce((t, l) => t + l.qty * l.price, 0) * (100 - c.discount)) / 100);

/** Never more than what was counted on the shelf; an item that was never counted has no limit. */
export function addToCart(s: State, c: Cart, itemId: string, by: number): Cart {
  const item = s.items.find((i) => i.id === itemId);
  if (!item) return c;
  const want = Math.max(0, (c.qty[itemId] ?? 0) + by),
    n = item.stock === null ? want : Math.min(want, Math.max(0, item.stock));
  const qty = { ...c.qty };
  if (n) qty[itemId] = n;
  else delete qty[itemId];
  return { ...c, qty };
}

export type Method = { kind: 'cash'; paid: Cash } | { kind: 'card' } | { kind: 'debt'; customerId: string };

export function sell(s: State, c: Cart, m: Method, saleId: string): Extract<Body, { type: 'sold' }> {
  const lines = cartLines(s, c),
    total = cartTotal(s, c);
  if (!lines.length) throw new Error('الفاتورة فاضية');
  let pay: Pay = 'card',
    paid: Cash = { u: 0, l: 0 },
    back: Cash = { u: 0, l: 0 },
    customerId = c.customerId;
  if (m.kind === 'cash') {
    if (!covers(total, m.paid, s.rate)) throw new Error('المبلغ ناقص');
    paid = m.paid;
    back = change(total, paid, s.rate);
    pay = (paid.l * 100) / s.rate > paid.u ? 'lbp' : 'usd';
  } else if (m.kind === 'debt') {
    if (!s.customers.some((x) => x.id === m.customerId)) throw new Error('اختار الزبون');
    pay = 'debt';
    customerId = m.customerId;
  }
  return {
    type: 'sold',
    saleId,
    no: s.lastNo + 1,
    lines,
    discount: c.discount,
    total,
    rate: s.rate,
    pay,
    customerId,
    paidU: paid.u,
    paidL: paid.l,
    backU: back.u,
    backL: back.l,
  };
}
export const saleLira = (v: { total: Cents; rate: number }): number => toLira(v.total, v.rate);
