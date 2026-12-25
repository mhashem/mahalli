import type { Body, Category, Notes, Role, ShopEvent } from '../src/domain/events.ts';
import { payOff, toLira, worth, type Cash } from '../src/domain/money.ts';
import { left, pay } from '../src/domain/payment.ts';
import { cartTotal, newCart, sell, type Cart, type Method } from '../src/domain/sale.ts';
import { fold, type State } from '../src/domain/state.ts';

/**
 * Made-up days in made-up shops, the same ones every time. The server adds them up too and must agree:
 * `npm run fixtures` writes them to fixtures/histories.json, which the tests of both sides read.
 */
export interface History {
  seed: number;
  events: ShopEvent[];
  state: State;
}

/** mulberry32: small, and the same on every machine. */
export function dice(seed: number) {
  let a = seed;
  const next = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (from: number, to: number) => from + Math.floor(next() * (to - from + 1));
  const pick = <T>(from: readonly T[]): T => from[int(0, from.length - 1)]!;
  const hex = (n: number) => Array.from({ length: n }, () => int(0, 15).toString(16)).join('');
  return {
    int,
    pick,
    chance: (percent: number) => int(1, 100) <= percent,
    uuid: () => `${hex(8)}-${hex(4)}-4${hex(3)}-a${hex(3)}-${hex(12)}`,
  };
}
type Dice = ReturnType<typeof dice>;

const ITEMS = ['خبز', 'لبنة', 'Pepsi 1.25L', 'جبنة عكاوي', 'صابون'];
const CUSTOMERS = ['أبو حسن', 'أم علي', 'جورج'];
const SUPPLIERS = ['الفرن', 'شركة الألبان'];
const CATEGORIES: Category[] = ['bakery', 'dairy', 'drinks', 'food', 'clean', 'other'];
const RATES = [89500, 89500, 90000, 89999, 100000, 15000];
const START = Date.UTC(2026, 10, 2, 6);

const itemId = (r: Dice) => `i${r.int(1, ITEMS.length)}`;
const customerId = (r: Dice) => `c${r.int(1, CUSTOMERS.length)}`;
const saleId = (r: Dice, s: State) => (s.sales.length && !r.chance(5) ? r.pick(s.sales).saleId : 'nothing');

/** Dollars only, lira only, or some of each: exact, or with something to give back. */
function cash(r: Dice, due: number, rate: number): Cash {
  if (r.chance(40)) return { u: r.pick([due, Math.ceil(due / 500) * 500, due + 2000]), l: 0 };
  const u = r.chance(50) ? 0 : r.int(0, due);
  const rest = Math.max(0, toLira(due, rate) - (u * rate) / 100);
  return { u, l: (Math.ceil(rest / 1000) + r.pick([0, 0, 1, 50, 173])) * 1000 };
}
/** Notes for what is due or for a part of it. None now and then: events from before tills wrote them stay in the log. */
function payment(r: Dice, due: number, rate: number): { amount: number; notes?: Notes } {
  if (r.chance(30)) return { amount: due };
  if (r.chance(30)) {
    // some dollars, and the lira that the till shows for the rest
    const u = r.int(0, due - 1);
    return pay(due, { u, l: left(due, { u, l: 0 }, rate).l }, rate);
  }
  const paid = r.chance(30) ? { u: r.int(0, due), l: r.int(0, 900) * 1000 } : cash(r, due, rate);
  const { amount, back } = payOff(due, paid, rate);
  return { amount, notes: { paidU: paid.u, paidL: paid.l, backU: back.u, backL: back.l, rate } };
}
function method(r: Dice, s: State, cart: Cart): Method {
  if (s.customers.length && r.chance(25)) return { kind: 'debt', customerId: r.pick(s.customers).id };
  if (r.chance(20)) return { kind: 'card' };
  return { kind: 'cash', paid: cash(r, cartTotal(s, cart), s.rate) };
}
/** Does not look at the shelf: two tills without a network can both sell the last piece. */
function cartOf(r: Dice, s: State): Cart {
  const ids = Array.from({ length: r.int(1, 4) }, () => r.pick(s.items).id);
  return {
    qty: Object.fromEntries(ids.map((id) => [id, r.int(1, 9)])),
    discount: r.pick([0, 0, 0, 5, 10, 33, 100]),
    customerId: r.pick([null, null, customerId(r)]),
  };
}

const saveItem = (r: Dice): Body => {
  const n = r.int(1, ITEMS.length);
  const price = r.int(0, 2500);
  return {
    type: 'itemSaved',
    item: {
      id: `i${n}`,
      name: ITEMS[n - 1]!,
      cat: r.pick(CATEGORIES),
      price,
      cost: r.int(0, price),
      min: r.int(0, 10),
      barcode: r.pick(['', '5281234567890']),
    },
  };
};

type Make = (r: Dice, s: State, log: readonly ShopEvent[]) => Body;
/** One for each type of event, so a new type does not compile until it is here. */
const make: Record<Body['type'], Make> = {
  branchOpened: (r) => ({
    type: 'branchOpened',
    name: 'محل',
    rate: r.pick(RATES),
    openU: r.int(0, 20000),
    openL: r.int(0, 3000) * 1000,
  }),
  rateSet: (r) => ({ type: 'rateSet', rate: r.pick(RATES) }),
  optionsSet: (r) => ({
    type: 'optionsSet',
    options: { print: r.chance(50), cashierDiscount: r.chance(50), blindCount: r.chance(50) },
  }),
  itemSaved: saveItem,
  itemRemoved: (r) => ({ type: 'itemRemoved', itemId: itemId(r) }),
  stockCounted: (r) => ({ type: 'stockCounted', itemId: itemId(r), qty: r.int(0, 20) }),
  stockReceived: (r) => ({ type: 'stockReceived', itemId: itemId(r), qty: r.int(1, 24) }),
  customerSaved: (r) => {
    const n = r.int(1, CUSTOMERS.length);
    return { type: 'customerSaved', customerId: `c${n}`, name: CUSTOMERS[n - 1]! + r.pick(['', ' ٢']) };
  },
  sold: (r, s) => {
    if (!s.items.length) return saveItem(r);
    const cart = { ...newCart(), ...cartOf(r, s) };
    // now and then a sale comes again under another event id
    return sell(s, cart, method(r, s, cart), r.chance(4) ? saleId(r, s) : `s${r.uuid().slice(0, 8)}`);
  },
  refunded: (r, s) => ({ type: 'refunded', saleId: saleId(r, s) }),
  debtPaid: (r, s) => {
    const id = customerId(r);
    const owed = s.customers.find((c) => c.id === id)?.balance ?? 0;
    const due = owed > 0 && r.chance(60) ? owed : r.int(1, 5000);
    return { type: 'debtPaid', customerId: id, ...payment(r, due, s.rate) };
  },
  debtBefore: (r, s) => {
    const owed = { u: r.pick([0, r.int(1, 9000)]), l: r.pick([0, r.int(1, 5000) * 1000]) };
    const event = { customerId: customerId(r), owedU: owed.u, owedL: owed.l, rate: s.rate };
    return { type: 'debtBefore', ...event, amount: worth(owed, s.rate) };
  },
  spent: (r, s) => ({
    type: 'spent',
    kind: r.pick(['كهربا', 'مي', 'أكل']),
    ...payment(r, r.int(1, 5000), s.rate),
  }),
  supplierBilled: (r, s) => ({
    type: 'supplierBilled',
    name: r.pick(SUPPLIERS),
    amount: r.int(1, 30000),
    ...(r.chance(50) ? { rate: s.rate } : {}),
  }),
  supplierPaid: (r, s) => ({
    type: 'supplierPaid',
    name: r.pick(SUPPLIERS),
    ...payment(r, r.int(1, 30000), s.rate),
  }),
  cashTaken: (r, s) => ({
    type: 'cashTaken',
    tookU: r.int(0, 100) * 100,
    tookL: r.int(0, 900) * 1000,
    note: r.pick(['', 'لصاحب المحل']),
    rate: s.rate,
  }),
  shiftClosed: (r) => ({
    type: 'shiftClosed',
    countedU: r.int(0, 50000),
    countedL: r.int(0, 5000) * 1000,
  }),
  undone: (r, _, log) => {
    // the till never takes back the opening: without a rate nothing can be sold
    const targets = log.filter((e) => e.type !== 'branchOpened');
    const target = r.chance(80) ? targets.at(-1) : r.pick(targets);
    return { type: 'undone', eventId: target && !r.chance(5) ? target.id : r.uuid() };
  },
};
const TYPES = Object.keys(make) as Body['type'][];
const OFTEN: Body['type'][] = [
  ...TYPES,
  ...Array<Body['type']>(12).fill('sold'),
  ...Array<Body['type']>(3).fill('refunded'),
  ...Array<Body['type']>(3).fill('undone'),
  'stockCounted',
  'stockReceived',
];

function history(seed: number): History {
  const r = dice(seed);
  const people = (['owner', 'manager', 'cashier'] satisfies Role[]).map(() => r.uuid());
  const events: ShopEvent[] = [];
  let at = START;
  const add = (type: Body['type']) => {
    at += r.int(1, 90) * 60_000;
    events.push({ ...make[type](r, fold(events), events), id: r.uuid(), at, by: r.pick(people) });
  };
  for (const type of ['branchOpened', 'itemSaved', 'itemSaved', 'stockCounted', 'customerSaved'] as const)
    add(type);
  for (let more = r.int(10, 30); more > 0; more--) {
    if (r.chance(6)) events.push(r.pick(events));
    else add(r.pick(OFTEN));
  }
  return { seed, events, state: fold(events) };
}

export const histories = (count = 200): History[] => Array.from({ length: count }, (_, i) => history(i + 1));

/** One history on a line, so a change to one is one line of a diff. */
export const toFile = (all: History[]): string => `[\n${all.map((h) => JSON.stringify(h)).join(',\n')}\n]\n`;
