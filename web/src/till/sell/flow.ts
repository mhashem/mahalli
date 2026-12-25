import type { Body, Item, ShopEvent } from '../../domain/events.ts';
import { MAX_CENTS, MAX_LINES, MAX_LIRA, refusal } from '../../domain/limits.ts';
import { change, covers, toLira, type Cash } from '../../domain/money.ts';
import { addToCart, cartLines, cartTotal, newCart, sell, type Cart, type Method } from '../../domain/sale.ts';
import type { State } from '../../domain/state.ts';

export type SoldBody = Extract<Body, { type: 'sold' }>;
export type SoldEvent = Extract<ShopEvent, { type: 'sold' }>;

/** One customer at the till, from the first item to the change. Nothing here touches the screen or the disk. */
export interface Flow {
  step: 'cart' | 'pay' | 'done';
  /** On a phone the invoice covers the shelf when it is open. */
  open: boolean;
  cart: Cart;
  /** What the customer gave. Nothing yet means the exact amount. */
  paid: Cash;
  /** Given once per sale, so that pressing again after a fault cannot sell twice. */
  saleId: string | null;
  held: Cart | null;
  done: SoldEvent | null;
}
/** The flow after a tap, and what to say when the tap could not do all it asked. */
export interface Step {
  flow: Flow;
  message?: string;
}

const NOTHING: Cash = { u: 0, l: 0 };
export const newFlow = (held: Cart | null = null): Flow => ({
  step: 'cart',
  open: false,
  cart: newCart(),
  paid: NOTHING,
  saleId: null,
  held,
  done: null,
});

export const TOO_MUCH = 'المبلغ أكبر من اللازم. قسّمها على فاتورتين.';
const TOO_LONG = 'الفاتورة مليانة. قبّضها وبلّش وحدة جديدة.';

export const isEmpty = (f: Flow): boolean => Object.keys(f.cart.qty).length === 0;
export const pieces = (f: Flow): number => Object.values(f.cart.qty).reduce((t, n) => t + n, 0);

/** An invoice the server would take if it were paid by card. */
function fits(s: State, cart: Cart): boolean {
  if (cartLines(s, cart).length === 0) return true;
  return refusal(sell(s, cart, { kind: 'card' }, 'x')) === null;
}
/** Back to the invoice with another cart in it. A sale that was finished makes room for a new one. */
const withCart = (f: Flow, cart: Cart): Flow => ({
  ...(f.step === 'done' ? newFlow(f.held) : f),
  step: 'cart',
  paid: NOTHING,
  saleId: null,
  cart,
});

const noMore = ({ name, stock }: Item): string =>
  stock !== null && stock > 0 ? `ما بقي غير ${stock} من ${name}` : `خلص ${name} حسب العدّ`;

/** Why a bigger invoice cannot be, or nothing when it can. */
function tooMany(s: State, old: Cart, cart: Cart, item: Item): string | undefined {
  if ((cart.qty[item.id] ?? 0) <= (old.qty[item.id] ?? 0)) return noMore(item);
  if (Object.keys(cart.qty).length > MAX_LINES) return TOO_LONG;
  return fits(s, cart) ? undefined : TOO_MUCH;
}

/** Without the items that another till took out of the shop since. */
export function stillSold(s: State, f: Flow): Step {
  const left = Object.entries(f.cart.qty).filter(([id]) => s.items.some((i) => i.id === id));
  if (left.length === Object.keys(f.cart.qty).length) return { flow: f };
  const cart = { ...f.cart, qty: Object.fromEntries(left) };
  return { flow: withCart(f, cart), message: 'في غرض انشال من البضاعة، فانشال من الفاتورة كمان' };
}

export function add(s: State, f: Flow, itemId: string, by = 1): Step {
  const old = f.step === 'done' ? newCart() : f.cart;
  const item = s.items.find((i) => i.id === itemId);
  if (!item) return { flow: f };
  const cart = addToCart(s, old, itemId, by);
  const message = by > 0 ? tooMany(s, old, cart, item) : undefined;
  return message ? { flow: f, message } : { flow: withCart(f, cart) };
}
export const discount = (s: State, f: Flow, percent: number): Step => {
  const cart = { ...f.cart, discount: percent };
  return fits(s, cart) ? { flow: withCart(f, cart) } : { flow: f, message: TOO_MUCH };
};
export const forCustomer = (f: Flow, customerId: string | null): Step => ({
  flow: { ...f, cart: { ...f.cart, customerId } },
});

/** Puts the invoice aside for the next customer, or takes it back. */
export function hold(f: Flow): Step {
  if (!isEmpty(f))
    return f.held
      ? { flow: f, message: 'في فاتورة معلّقة قبلها' }
      : { flow: newFlow(f.cart), message: 'الفاتورة معلّقة، خود الزبون اللي بعده' };
  return { flow: f.held ? { ...newFlow(), cart: f.held, open: f.open } : f };
}

export const show = (f: Flow, open: boolean): Step => ({ flow: { ...f, open } });
export const toPay = (f: Flow): Step => ({
  flow: isEmpty(f) ? f : { ...f, step: 'pay', paid: NOTHING, saleId: f.saleId ?? crypto.randomUUID() },
});
export const backToCart = (f: Flow): Step => ({ flow: { ...f, step: 'cart' } });

export interface Due {
  total: number;
  /** The same in lira, as the customer is told */
  lira: number;
  /** What counts as given: nothing typed means the exact amount */
  given: Cash;
  typed: boolean;
  enough: boolean;
  back: Cash;
  missing: number;
}
export function due(s: State, f: Flow): Due {
  const total = cartTotal(s, f.cart);
  const typed = f.paid.u > 0 || f.paid.l > 0;
  const given = typed ? f.paid : { u: total, l: 0 };
  const enough = covers(total, given, s.rate);
  const missing = enough ? 0 : total - Math.round(given.u + (given.l * 100) / s.rate);
  return {
    total,
    lira: toLira(total, s.rate),
    given,
    typed,
    enough,
    back: enough ? change(total, given, s.rate) : NOTHING,
    missing,
  };
}

/** What the customer gave, all of it. Refused when the sale could not be written with it. */
export function give(s: State, f: Flow, paid: Cash): Step {
  if (cartLines(s, f.cart).length === 0) return { flow: f };
  const next = { ...f, paid };
  const { enough, given } = due(s, next);
  const ok = enough
    ? refusal(sell(s, f.cart, { kind: 'cash', paid: given }, 'x')) === null
    : paid.u <= MAX_CENTS && paid.l <= MAX_LIRA;
  return ok ? { flow: next } : { flow: f, message: 'هالمبلغ أكبر من اللازم' };
}
export const giveMore = (s: State, f: Flow, more: Partial<Cash>): Step =>
  give(s, f, { u: f.paid.u + (more.u ?? 0), l: f.paid.l + (more.l ?? 0) });
export const giveExact = (s: State, f: Flow): Step => give(s, f, { u: cartTotal(s, f.cart), l: 0 });

/** The event to write, or the words that say what is missing. */
export function toSell(s: State, f: Flow, how: 'cash' | 'card' | { customerId: string }): SoldBody | string {
  const method: Method =
    how === 'card'
      ? { kind: 'card' }
      : how === 'cash'
        ? { kind: 'cash', paid: due(s, f).given }
        : { kind: 'debt', customerId: how.customerId };
  try {
    const body = sell(s, f.cart, method, f.saleId ?? crypto.randomUUID());
    return refusal(body) === null ? body : TOO_MUCH;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}
export const finished = (f: Flow, done: SoldEvent): Step => ({
  flow: { ...newFlow(f.held), step: 'done', open: true, done },
});
/** The page closed after the sale was written and before that was shown: it is sold, and must not be sold again. */
export function settled(s: State, f: Flow): Flow {
  const sale = f.saleId === null ? undefined : s.sales.find((v) => v.saleId === f.saleId);
  return sale ? finished(f, sale).flow : f;
}
/** The invoice as it was before a sale that was taken back, to put it right. */
export function reopened(f: Flow, sale: SoldEvent): Step {
  const qty = Object.fromEntries(sale.lines.map((l) => [l.itemId, l.qty]));
  const cart: Cart = { qty, discount: sale.discount, customerId: sale.customerId };
  return { flow: { ...newFlow(f.held), cart, open: true } };
}
