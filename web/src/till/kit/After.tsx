import { cash, lbp, usd, type Cash } from '../../domain/money.ts';
import { left, pay } from '../../domain/payment.ts';
import { Money, TwoPrices } from '../../ui/index.ts';

export interface AfterProps {
  owed: number;
  given: Cash | null;
  rate: number;
  /** «عليه» for a customer, «إلو» for a supplier */
  whose: string;
  /** What to do when it is more than what is owed: «أكتر من اللي عليه. رجّعلو» */
  over: string;
}
/** What is left of a debt after these notes, or what goes back when they are more than it. */
export function After({ owed, given, rate, whose, over }: AfterProps) {
  const notes = given ?? { u: 0, l: 0 };
  const { backU, backL } = pay(owed, notes, rate).notes;
  if (backU || backL)
    return (
      <output className="after after--back">
        {over} <Money>{cash({ u: backU, l: backL })}</Money>
      </output>
    );
  const rest = left(owed, notes, rate);
  if (rest.u === 0) return <output className="after">هيك بيصير خالص</output>;
  return (
    <output className="after">
      <span>{given ? `بيبقى ${whose}` : whose}</span> <TwoPrices other={lbp(rest.l)}>{usd(rest.u)}</TwoPrices>
    </output>
  );
}
