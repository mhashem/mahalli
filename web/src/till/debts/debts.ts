import { usd } from '../../domain/money.ts';
import type { Customer } from '../../domain/state.ts';
import { day } from '../receipt/text.ts';
import { plain } from '../sell/find.ts';

/** What customers owe the shop. Someone who paid too much does not lower what the others owe. */
export const outside = (customers: readonly Customer[]): number =>
  customers.reduce((t, c) => t + Math.max(0, c.balance), 0);

/** The biggest debt first. */
export const debtors = (customers: readonly Customer[], query: string): Customer[] =>
  customers.filter((c) => plain(c.name).includes(plain(query))).toSorted((a, b) => b.balance - a.balance);

export function lastMove({ moves, balance }: Customer): string {
  const last = moves.at(-1);
  if (!last || balance === 0) return 'ما عليه شي';
  return `آخر حركة: ${last.text}، ${day(last.at)}`;
}

/** The keys of a payment. None takes more than the debt, so $20 on a debt of $12 takes $12. */
export function payments(balance: number): { label: string; amount: number }[] {
  const owed = Math.max(0, balance);
  const keys = [500, 1000, 2000].map((n) => ({
    label: `$${n / 100}`,
    amount: Math.min(n, owed),
  }));
  return [...keys, { label: 'كلّن', amount: owed }];
}

export const sameName = (customers: readonly Customer[], name: string): Customer | undefined =>
  customers.find((c) => plain(c.name) === plain(name));

export const tooMuch =
  (balance: number) =>
  (n: number): string | undefined =>
    n > balance ? `أكتر من اللي عليه: ${usd(balance)}` : undefined;
