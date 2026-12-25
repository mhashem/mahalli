import type { Body, ItemInfo, Line, Notes } from './events.ts';
import { change, covers, payOff, worth } from './money.ts';

/** What the server takes from a till: `domain::check` in Rust. `fixtures/limits.json` keeps the two equal. */
export const MAX_CENTS = 100_000_000;
export const MAX_LIRA = 1_000_000_000_000;
export const MAX_RATE = 10_000_000;
export const MAX_QTY = 1_000_000;
export const MAX_LINES = 500;
export const MAX_ID = 64;
export const MAX_NAME = 200;
const MAX_NO = 9_999_999_999;

type Sold = Extract<Body, { type: 'sold' }>;
/** The name of the field that is wrong, or null. */
type Wrong = string | null;

const within = (field: string, n: number, from: number, to: number): Wrong =>
  Number.isSafeInteger(n) && n >= from && n <= to ? null : field;
const cents = (field: string, n: number) => within(field, n, 0, MAX_CENTS);
const lira = (field: string, n: number) => within(field, n, 0, MAX_LIRA);
const rate = (n: number) => within('rate', n, 1, MAX_RATE);
/** Counted in characters as Rust counts them, not in halves of an emoji. */
const text = (field: string, s: string, from: number, to: number): Wrong => {
  const size = Array.from(s).length;
  return size >= from && size <= to && !s.includes('\0') ? null : field;
};
const id = (field: string, s: string) => text(field, s, 1, MAX_ID);
const name = (field: string, s: string) => text(field, s, 0, MAX_NAME);

const item = (i: ItemInfo): Wrong =>
  id('id', i.id) ??
  name('name', i.name) ??
  text('barcode', i.barcode, 0, MAX_ID) ??
  cents('price', i.price) ??
  cents('cost', i.cost) ??
  within('min', i.min, 0, MAX_QTY);

const line = (l: Line): Wrong =>
  id('itemId', l.itemId) ??
  name('name', l.name) ??
  within('qty', l.qty, 1, MAX_QTY) ??
  cents('price', l.price) ??
  cents('cost', l.cost);

const lines = (all: Line[]): Wrong =>
  all.length > 0 && all.length <= MAX_LINES
    ? all.reduce<Wrong>((wrong, l) => wrong ?? line(l), null)
    : 'lines';

const amounts = (e: Sold): Wrong =>
  within('no', e.no, 1, MAX_NO) ??
  within('discount', e.discount, 0, 100) ??
  cents('total', e.total) ??
  rate(e.rate) ??
  cents('paidU', e.paidU) ??
  lira('paidL', e.paidL) ??
  cents('backU', e.backU) ??
  lira('backL', e.backL);

function total(e: Sold): Wrong {
  const full = e.lines.reduce((t, l) => t + l.qty * l.price, 0);
  return e.total === Math.round((full * (100 - e.discount)) / 100) ? null : 'total';
}
function noCash(e: Sold): Wrong {
  if (e.paidU || e.paidL || e.backU || e.backL) return 'paid';
  return e.pay === 'debt' && e.customerId === null ? 'customerId' : null;
}
function paid(e: Sold): Wrong {
  if (e.pay === 'card' || e.pay === 'debt') return noCash(e);
  const given = { u: e.paidU, l: e.paidL };
  if (!covers(e.total, given, e.rate)) return 'paid';
  const back = change(e.total, given, e.rate);
  return back.u === e.backU && back.l === e.backL ? null : 'change';
}
const sold = (e: Sold): Wrong =>
  id('saleId', e.saleId) ??
  (e.customerId === null ? null : id('customerId', e.customerId)) ??
  amounts(e) ??
  lines(e.lines) ??
  total(e) ??
  paid(e);

/** The notes paid the whole of something that was due, and the change is exact; or a part of it, without change. */
function agree(amount: number, n: Notes): boolean {
  const given = { u: n.paidU, l: n.paidL };
  const all = payOff(amount, given, n.rate);
  if (all.amount === amount && all.back.u === n.backU && all.back.l === n.backL) return true;
  return n.backU === 0 && n.backL === 0 && worth(given, n.rate) === amount;
}
const paidWith = (amount: number, n: Notes | undefined): Wrong =>
  cents('amount', amount) ??
  (n &&
    (cents('paidU', n.paidU) ??
      lira('paidL', n.paidL) ??
      cents('backU', n.backU) ??
      lira('backL', n.backL) ??
      rate(n.rate) ??
      (agree(amount, n) ? null : 'notes'))) ??
  null;
const before = (e: Extract<Body, { type: 'debtBefore' }>): Wrong =>
  id('customerId', e.customerId) ??
  cents('amount', e.amount) ??
  cents('owedU', e.owedU) ??
  lira('owedL', e.owedL) ??
  rate(e.rate) ??
  (worth({ u: e.owedU, l: e.owedL }, e.rate) === e.amount ? null : 'notes');

type Checks = { [T in Body['type']]: (e: Extract<Body, { type: T }>) => Wrong };
const checks: Checks = {
  branchOpened: (e) =>
    name('name', e.name) ?? rate(e.rate) ?? cents('openU', e.openU) ?? lira('openL', e.openL),
  rateSet: (e) => rate(e.rate),
  optionsSet: () => null,
  itemSaved: (e) => item(e.item),
  itemRemoved: (e) => id('itemId', e.itemId),
  stockCounted: (e) => id('itemId', e.itemId) ?? within('qty', e.qty, 0, MAX_QTY),
  stockReceived: (e) => id('itemId', e.itemId) ?? within('qty', e.qty, 0, MAX_QTY),
  customerSaved: (e) => id('customerId', e.customerId) ?? name('name', e.name),
  sold,
  refunded: (e) => id('saleId', e.saleId),
  debtPaid: (e) => id('customerId', e.customerId) ?? paidWith(e.amount, e.notes),
  debtBefore: before,
  spent: (e) => name('kind', e.kind) ?? paidWith(e.amount, e.notes),
  supplierBilled: (e) =>
    name('name', e.name) ?? cents('amount', e.amount) ?? (e.rate === undefined ? null : rate(e.rate)),
  supplierPaid: (e) => name('name', e.name) ?? paidWith(e.amount, e.notes),
  cashTaken: (e) => cents('tookU', e.tookU) ?? lira('tookL', e.tookL) ?? name('note', e.note) ?? rate(e.rate),
  shiftClosed: (e) => cents('countedU', e.countedU) ?? lira('countedL', e.countedL),
  undone: () => null,
};

/** Null when the server will take it, or the name of the first field it would refuse. */
export const refusal = (body: Body): string | null => (checks[body.type] as (e: Body) => Wrong)(body);
