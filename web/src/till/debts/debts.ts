import { lbp, toLira, usd, worth, type Cash } from '../../domain/money.ts';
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

/** The notes that a payment has a key for. */
export const KEYS = [500, 1000, 2000];

export const sameName = (customers: readonly Customer[], name: string): Customer | undefined =>
  customers.find((c) => plain(c.name) === plain(name));

/** The event of a debt that is older than the shop's book here, and what is said of it. */
export function debtBefore(customerId: string, owed: Cash, rate: number) {
  const amount = worth(owed, rate);
  const body = { type: 'debtBefore', customerId, amount, owedU: owed.u, owedL: owed.l, rate } as const;
  return [body, `انكتب عليه من قبل: ${usd(amount)} (${lbp(toLira(amount, rate))})`] as const;
}
