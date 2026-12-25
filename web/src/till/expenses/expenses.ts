import { liraOf } from '../../domain/payment.ts';
import type { State } from '../../domain/state.ts';

type Spent = State['spent'];
export type Supplier = State['suppliers'][number];

export const OTHER = 'غيرو';
export const KINDS = ['كهربا', 'إيجار', 'معاش', 'توصيل', OTHER].map((id) => ({ id, label: id }));

/** What went out since midnight, the newest first. In lira each counts at the rate it was paid at. */
export function today(spent: Spent, now: number): { rows: Spent; sum: number; lira: number } {
  const from = new Date(now).setHours(0, 0, 0, 0);
  const rows = spent.filter((x) => x.at >= from).toReversed();
  const sum = (of: (x: Spent[number]) => number) => rows.reduce((t, x) => t + of(x), 0);
  return { rows, sum: sum((x) => x.amount), lira: sum((x) => liraOf(x.amount, x.rate)) };
}

/** Those who wait for money first; the others keep their order. */
export const suppliersFirst = (suppliers: readonly Supplier[]): Supplier[] =>
  suppliers.toSorted((a, b) => Number(b.owed > 0) - Number(a.owed > 0));
