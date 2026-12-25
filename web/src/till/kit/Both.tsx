import { cash, lbp, usd, worth, type Cash, type Cents } from '../../domain/money.ts';
import { liraOf } from '../../domain/payment.ts';
import { Money, TwoPrices } from '../../ui/index.ts';

/** Dollars with their lira. The rate is that of the event for what happened, and today's for what is still owed. */
export function Both({ cents, rate }: { cents: Cents; rate: number }) {
  if (cents === 0) return <Money>{usd(0)}</Money>;
  return <TwoPrices other={lbp(liraOf(cents, rate))}>{usd(cents)}</TwoPrices>;
}

/** The notes themselves, with what they are in the other currency; for some of each, all of it in dollars. */
export function NotesWorth({ of, rate }: { of: Cash; rate: number }) {
  const value = worth(of, rate);
  return <TwoPrices other={of.l === 0 ? lbp(liraOf(value, rate)) : usd(value)}>{cash(of)}</TwoPrices>;
}
