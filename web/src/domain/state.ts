import { invoiceLabel } from './invoice.ts';
import type { Cash, Cents, Lira } from './money.ts';
import type { Item, Notes, Options, ShopEvent } from './events.ts';
import { Keyed } from './keyed.ts';
import { dollarNotes } from './payment.ts';

export type Sale = Extract<ShopEvent, { type: 'sold' }> & { refunded: boolean };
export interface Move {
  text: string;
  amount: Cents;
  at: number;
  /** Of that moment, here and below. An event from a till that did not write it has the one that held then. */
  rate: number;
  /** What was handed over. Only a payment has them */
  notes?: Notes;
}
/** Cash that went out of the drawer without being an expense. */
export interface Taken extends Cash {
  note: string;
  at: number;
  rate: number;
}
export interface Customer {
  id: string;
  name: string;
  moves: Move[];
  balance: Cents;
}
export interface Supplier {
  name: string;
  owed: Cents;
  moves: Move[];
}
export interface Shift {
  at: number;
  by: string;
  expectedU: Cents;
  expectedL: Lira;
  countedU: Cents;
  countedL: Lira;
  takenU: Cents;
  takenL: Lira;
}
export interface Drawer {
  openU: Cents;
  openL: Lira;
  salesU: Cents;
  salesL: Lira;
  debtsU: Cents;
  debtsL: Lira;
  outU: Cents;
  outL: Lira;
  takenU: Cents;
  takenL: Lira;
}
export interface State {
  shop: string | null;
  rate: number;
  options: Options;
  items: Item[];
  customers: Customer[];
  sales: Sale[];
  spent: { kind: string; amount: Cents; at: number; rate: number }[];
  suppliers: Supplier[];
  taken: Taken[];
  drawer: Drawer;
  shifts: Shift[];
  lastNo: number;
}

const drawer = (openU = 0, openL = 0): Drawer => ({
  openU,
  openL,
  salesU: 0,
  salesL: 0,
  debtsU: 0,
  debtsL: 0,
  outU: 0,
  outL: 0,
  takenU: 0,
  takenL: 0,
});
export const empty = (): State => ({
  shop: null,
  rate: 0,
  options: { print: false, cashierDiscount: true, blindCount: true },
  items: [],
  customers: [],
  sales: [],
  spent: [],
  suppliers: [],
  taken: [],
  drawer: drawer(),
  shifts: [],
  lastNo: 1000,
});

export const expected = (d: Drawer): Cash => ({
  u: d.openU + d.salesU + d.debtsU - d.outU - d.takenU,
  l: d.openL + d.salesL + d.debtsL - d.outL - d.takenL,
});
export const isLow = (i: Item): boolean => i.stock !== null && i.stock <= i.min;

/** The same state with its lists as `Keyed`, so adding up a year of events stays linear. */
type Draft = Omit<State, 'items' | 'customers' | 'sales' | 'suppliers'> & {
  items: Keyed<Item>;
  customers: Keyed<Customer>;
  sales: Keyed<Sale>;
  suppliers: Keyed<Supplier>;
};
const thaw = (s: State): Draft => ({
  ...s,
  items: new Keyed(s.items, (x) => x.id),
  customers: new Keyed(s.customers, (x) => x.id),
  sales: new Keyed(s.sales, (x) => x.saleId),
  suppliers: new Keyed(s.suppliers, (x) => x.name),
  spent: [...s.spent],
  taken: [...s.taken],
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
function owe(d: Draft, name: string, m: Move): void {
  const old = d.suppliers.get(name);
  d.suppliers.set({ name, owed: (old?.owed ?? 0) + m.amount, moves: [...(old?.moves ?? []), m] });
}
/** The notes of an amount and their rate. An event without them is from when it was all dollars. */
const notesOf = (d: Draft, e: { amount: Cents; notes?: Notes }): Notes =>
  e.notes ?? dollarNotes(e.amount, d.rate);
const paid = (e: { amount: Cents; at: number }, notes: Notes): Move => ({
  text: 'دفعة',
  amount: -e.amount,
  at: e.at,
  rate: notes.rate,
  notes,
});
const payOut = (d: Draft, n: Notes): void => {
  const { outU, outL } = d.drawer;
  d.drawer = { ...d.drawer, outU: outU + n.paidU - n.backU, outL: outL + n.paidL - n.backL };
};
/** Adds the money and the debt of a sale, or takes them away again for a refund. */
function settle(d: Draft, v: Sale, sign: 1 | -1, text: string, at: number): void {
  shelf(d, v.lines, sign === 1 ? -1 : 1);
  if (v.pay === 'debt' && v.customerId)
    move(d, v.customerId, { text, amount: sign * v.total, at, rate: v.rate });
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
    const n = notesOf(d, e);
    move(d, e.customerId, paid(e, n));
    const { debtsU, debtsL } = d.drawer;
    d.drawer = { ...d.drawer, debtsU: debtsU + n.paidU - n.backU, debtsL: debtsL + n.paidL - n.backL };
  },
  debtBefore: (d, e) => move(d, e.customerId, { text: 'من قبل', amount: e.amount, at: e.at, rate: e.rate }),
  spent: (d, e) => {
    const n = notesOf(d, e);
    d.spent.push({ kind: e.kind, amount: e.amount, at: e.at, rate: n.rate });
    payOut(d, n);
  },
  supplierBilled: (d, e) =>
    owe(d, e.name, { text: 'فاتورة', amount: e.amount, at: e.at, rate: e.rate ?? d.rate }),
  supplierPaid: (d, e) => {
    const n = notesOf(d, e);
    owe(d, e.name, paid(e, n));
    payOut(d, n);
  },
  cashTaken: (d, e) => {
    d.taken.push({ u: e.tookU, l: e.tookL, note: e.note, at: e.at, rate: e.rate });
    d.drawer = { ...d.drawer, takenU: d.drawer.takenU + e.tookU, takenL: d.drawer.takenL + e.tookL };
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
      takenU: d.drawer.takenU,
      takenL: d.drawer.takenL,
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
export const STATE_VERSION = 4;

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
  'debtBefore',
  'spent',
  'supplierBilled',
  'supplierPaid',
  'cashTaken',
  'shiftClosed',
  'customerSaved',
]);
/** Only the very last thing can be taken back, so nothing built on it can break. */
export function lastUndoable(events: readonly ShopEvent[]): ShopEvent | null {
  const e = events.at(-1);
  return e && UNDOABLE.has(e.type) ? e : null;
}
