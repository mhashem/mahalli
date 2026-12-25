import { invoiceLabel } from './invoice.ts';
import type { Cents, Lira } from './money.ts';
import type { Item, Options, ShopEvent } from './events.ts';
import { Keyed } from './keyed.ts';

export type Sale = Extract<ShopEvent, { type: 'sold' }> & { refunded: boolean };
export interface Move {
  text: string;
  amount: Cents;
  at: number;
}
export interface Customer {
  id: string;
  name: string;
  moves: Move[];
  balance: Cents;
}
export interface Shift {
  at: number;
  by: string;
  expectedU: Cents;
  expectedL: Lira;
  countedU: Cents;
  countedL: Lira;
}
export interface Drawer {
  openU: Cents;
  openL: Lira;
  salesU: Cents;
  salesL: Lira;
  debts: Cents;
  out: Cents;
}
export interface State {
  shop: string | null;
  rate: number;
  options: Options;
  items: Item[];
  customers: Customer[];
  sales: Sale[];
  spent: { kind: string; amount: Cents; at: number }[];
  suppliers: { name: string; owed: Cents }[];
  drawer: Drawer;
  shifts: Shift[];
  lastNo: number;
}

const drawer = (openU = 0, openL = 0): Drawer => ({ openU, openL, salesU: 0, salesL: 0, debts: 0, out: 0 });
export const empty = (): State => ({
  shop: null,
  rate: 0,
  options: { print: false, cashierDiscount: true, blindCount: true },
  items: [],
  customers: [],
  sales: [],
  spent: [],
  suppliers: [],
  drawer: drawer(),
  shifts: [],
  lastNo: 1000,
});

export const expected = (d: Drawer): { u: Cents; l: Lira } => ({
  u: d.openU + d.salesU + d.debts - d.out,
  l: d.openL + d.salesL,
});
export const isLow = (i: Item): boolean => i.stock !== null && i.stock <= i.min;

/** The same state with its lists as `Keyed`, so adding up a year of events stays linear. */
type Draft = Omit<State, 'items' | 'customers' | 'sales' | 'suppliers'> & {
  items: Keyed<Item>;
  customers: Keyed<Customer>;
  sales: Keyed<Sale>;
  suppliers: Keyed<State['suppliers'][number]>;
};
const thaw = (s: State): Draft => ({
  ...s,
  items: new Keyed(s.items, (x) => x.id),
  customers: new Keyed(s.customers, (x) => x.id),
  sales: new Keyed(s.sales, (x) => x.saleId),
  suppliers: new Keyed(s.suppliers, (x) => x.name),
  spent: [...s.spent],
  shifts: [...s.shifts],
});
const freeze = (d: Draft): State => ({
  ...d,
  items: d.items.list(),
  customers: d.customers.list(),
  sales: d.sales.list(),
  suppliers: d.suppliers.list(),
});

function edit<T>(list: Keyed<T>, id: string, f: (x: T) => T): void {
  const old = list.get(id);
  if (old !== undefined) list.set(f(old));
}
const move = (d: Draft, id: string, m: Move) =>
  edit(d.customers, id, (c) => ({ ...c, moves: [...c.moves, m], balance: c.balance + m.amount }));
const shelf = (d: Draft, lines: { itemId: string; qty: number }[], sign: 1 | -1) =>
  lines.forEach((l) =>
    edit(d.items, l.itemId, (i) => (i.stock === null ? i : { ...i, stock: i.stock + sign * l.qty })),
  );
const owe = (d: Draft, name: string, amount: Cents) =>
  d.suppliers.set({ name, owed: (d.suppliers.get(name)?.owed ?? 0) + amount });
const takeOut = (d: Draft, amount: Cents) => {
  d.drawer = { ...d.drawer, out: d.drawer.out + amount };
};
/** Adds the money and the debt of a sale, or takes them away again for a refund. */
function settle(d: Draft, v: Sale, sign: 1 | -1, text: string, at: number): void {
  shelf(d, v.lines, sign === 1 ? -1 : 1);
  if (v.pay === 'debt' && v.customerId) move(d, v.customerId, { text, amount: sign * v.total, at });
  d.drawer = {
    ...d.drawer,
    salesU: d.drawer.salesU + sign * (v.paidU - v.backU),
    salesL: d.drawer.salesL + sign * (v.paidL - v.backL),
  };
}

type On = { [T in ShopEvent['type']]: (d: Draft, e: Extract<ShopEvent, { type: T }>) => void };
const on: On = {
  branchOpened: (d, e) => {
    d.shop = e.name;
    d.rate = e.rate;
    d.drawer = drawer(e.openU, e.openL);
  },
  rateSet: (d, e) => {
    d.rate = e.rate;
  },
  optionsSet: (d, e) => {
    d.options = e.options;
  },
  itemSaved: (d, e) => {
    d.items.set({ ...e.item, stock: d.items.get(e.item.id)?.stock ?? null });
  },
  itemRemoved: (d, e) => {
    d.items.delete(e.itemId);
  },
  stockCounted: (d, e) => edit(d.items, e.itemId, (i) => ({ ...i, stock: e.qty })),
  stockReceived: (d, e) => edit(d.items, e.itemId, (i) => ({ ...i, stock: (i.stock ?? 0) + e.qty })),
  customerSaved: (d, e) => {
    const old = d.customers.get(e.customerId);
    d.customers.set({
      id: e.customerId,
      moves: old?.moves ?? [],
      balance: old?.balance ?? 0,
      name: e.name,
    });
  },
  sold: (d, e) => {
    if (d.sales.get(e.saleId)) return;
    const sale: Sale = { ...e, refunded: false };
    d.sales.set(sale);
    settle(d, sale, 1, `فاتورة ${invoiceLabel(e.no)}`, e.at);
  },
  refunded: (d, e) => {
    const sale = d.sales.get(e.saleId);
    if (!sale || sale.refunded) return;
    d.sales.set({ ...sale, refunded: true });
    settle(d, sale, -1, `رجّع ${invoiceLabel(sale.no)}`, e.at);
  },
  debtPaid: (d, e) => {
    move(d, e.customerId, { text: 'دفعة', amount: -e.amount, at: e.at });
    d.drawer = { ...d.drawer, debts: d.drawer.debts + e.amount };
  },
  spent: (d, e) => {
    d.spent.push({ kind: e.kind, amount: e.amount, at: e.at });
    takeOut(d, e.amount);
  },
  supplierBilled: (d, e) => {
    owe(d, e.name, e.amount);
  },
  supplierPaid: (d, e) => {
    owe(d, e.name, -e.amount);
    takeOut(d, e.amount);
  },
  shiftClosed: (d, e) => {
    const x = expected(d.drawer);
    d.shifts.push({
      at: e.at,
      by: e.by,
      expectedU: x.u,
      expectedL: x.l,
      countedU: e.countedU,
      countedL: e.countedL,
    });
    d.drawer = drawer(e.countedU, e.countedL);
  },
  undone: () => {},
};
/** An older till may pull a type that only a newer one knows: it goes on without it instead of stopping. */
const step = (d: Draft, e: ShopEvent) =>
  (on[e.type] as ((d: Draft, e: ShopEvent) => void) | undefined)?.(d, e);

/** One more event on a finished state. For `undone`, fold the whole list again. */
export function apply(s: State, e: ShopEvent): State {
  const d = thaw(s);
  step(d, e);
  if (e.type === 'sold') d.lastNo = Math.max(d.lastNo, e.no);
  return freeze(d);
}

export const undoneIds = (events: readonly ShopEvent[]): string[] =>
  events.flatMap((e) => (e.type === 'undone' ? [e.eventId] : []));

/** Raise it whenever the same events would add up to something else, so tills drop the sums they kept. */
export const STATE_VERSION = 2;

/** Adds more events to a finished state. What `undone` names does not count; none of it may be in `s` already. */
export function extend(s: State, events: readonly ShopEvent[], undone: ReadonlySet<string>): State {
  const seen = new Set<string>();
  const d = thaw(s);
  for (const e of events) {
    if (seen.has(e.id)) continue;
    seen.add(e.id);
    if (e.type === 'sold') d.lastNo = Math.max(d.lastNo, e.no); // an undone sale's number is never given again
    if (!undone.has(e.id)) step(d, e);
  }
  return freeze(d);
}

/** Adds the events up. A repeated id counts once, and an undone event does not count at all. */
export const fold = (events: readonly ShopEvent[]): State =>
  extend(empty(), events, new Set(undoneIds(events)));

const UNDOABLE = new Set<ShopEvent['type']>([
  'sold',
  'refunded',
  'itemSaved',
  'itemRemoved',
  'stockCounted',
  'stockReceived',
  'debtPaid',
  'spent',
  'supplierBilled',
  'supplierPaid',
  'shiftClosed',
  'customerSaved',
]);
/** Only the very last thing can be taken back, so nothing built on it can break. */
export function lastUndoable(events: readonly ShopEvent[]): ShopEvent | null {
  const e = events.at(-1);
  return e && UNDOABLE.has(e.type) ? e : null;
}
