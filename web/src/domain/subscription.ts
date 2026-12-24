import type { Cents } from './money.ts';

/** What an account pays, and where it stands. Every amount comes from the plan. The server has the last word. */
export interface Plan {
  baseCents: Cents;
  perBranchCents: Cents;
  perUserCents: Cents;
}
/** Percent off, until a moment that no longer counts. */
export interface Discount {
  pct: number;
  until: number;
}
export type Status = 'trial' | 'active' | 'late';

export function monthly(
  plan: Plan,
  branches: number,
  users: number,
  discount: Discount | null,
  now: number,
): Cents {
  const full = plan.baseCents + plan.perBranchCents * branches + plan.perUserCents * users;
  const pct = discount && now < discount.until ? discount.pct : 0;
  return Math.round((full * (100 - pct)) / 100);
}

export function status(trialEnds: number, paidUntil: number | null, now: number): Status {
  if (now < trialEnds) return 'trial';
  return paidUntil !== null && now < paidUntil ? 'active' : 'late';
}
