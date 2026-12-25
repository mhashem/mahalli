import type { Notes } from './events.ts';
import { payOff, toLira, worth, type Cash, type Cents, type Lira } from './money.ts';

const NOTHING: Cash = { u: 0, l: 0 };
/** Dollars and no lira: what a key or «كلّن» means. */
export const inDollars = (u: Cents): Cash => ({ u, l: 0 });

const notesOf = (paid: Cash, back: Cash, rate: number): Notes => ({
  paidU: paid.u,
  paidL: paid.l,
  backU: back.u,
  backL: back.l,
  rate,
});

/** Notes for something that is due, as an event holds them: never more than what is due, and what goes back. */
export function pay(due: Cents, paid: Cash, rate: number): { amount: Cents; notes: Notes } {
  const { amount, back } = payOff(due, paid, rate);
  return { amount, notes: notesOf(paid, back, rate) };
}
/** Notes that are the amount, such as those of an expense. */
export const spend = (paid: Cash, rate: number): { amount: Cents; notes: Notes } => ({
  amount: worth(paid, rate),
  notes: notesOf(paid, NOTHING, rate),
});

/** The same in lira, also below zero, and never minus nothing. */
export const liraOf = (c: Cents, rate: number): Lira => (c < 0 ? -toLira(-c, rate) || 0 : toLira(c, rate));
