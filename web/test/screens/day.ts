import type { ShopEvent } from '../../src/domain/events.ts';
import { sell, type Method } from '../../src/domain/sale.ts';
import { apply, fold, type State } from '../../src/domain/state.ts';
import { RANA } from '../till/shop.ts';
import { OWNER, shopEvents } from './shop.ts';

/** Never in the future and never yesterday, whatever the hour of the test: the first minutes of today, in order. */
export const midnight = (now = Date.now()): number => new Date(now).setHours(0, 0, 0, 0);

const EXACT = { kind: 'cash', paid: { u: 1_000_000, l: 0 } } as const;
const PAYS: Method[] = [
  EXACT,
  { kind: 'card' },
  { kind: 'cash', paid: { u: 0, l: 20_000_000 } },
  { kind: 'debt', customerId: 'c1' },
  { kind: 'debt', customerId: 'c2' },
];

/** What comes after the shop of the design is open: sales of today in every way to pay, a payment, expenses. */
export function dayEvents(sales = 10, now = Date.now()): ShopEvent[] {
  const step = (now - midnight(now)) / (sales + 8);
  let state: State = fold(shopEvents());
  const all: ShopEvent[] = [];
  const add = (body: object, by = OWNER.id) => {
    const n = all.length + 1;
    const event = { ...body, id: `day-${n}`, at: Math.floor(midnight(now) + n * step), by } as ShopEvent;
    all.push(event);
    state = apply(state, event);
  };
  for (let i = 0; i < sales; i++) {
    const item = state.items[(i * 5) % state.items.length]!;
    const next = state.items[(i * 5 + 3) % state.items.length]!;
    const cart = { qty: { [item.id]: 1 + (i % 3), [next.id]: 1 }, discount: 0, customerId: null };
    add(sell(state, cart, PAYS[i % PAYS.length]!, `day-sale-${i}`), i % 2 ? RANA.id : OWNER.id);
  }
  add({ type: 'debtPaid', customerId: 'c2', amount: 200 });
  add({ type: 'spent', kind: 'كهربا', amount: 1200 });
  add({ type: 'spent', kind: 'توصيل', amount: 500 });
  add({ type: 'supplierBilled', name: 'شركة الألبان', amount: 8400 });
  add({ type: 'supplierBilled', name: 'موزّع المشروبات', amount: 6150 });
  return all;
}
