import { lbp, usd, worth, type Cash } from '../../domain/money.ts';
import { liraOf } from '../../domain/payment.ts';
import { Field, TwoPrices } from '../../ui/index.ts';
import { typedCents, typedLira } from './typed.ts';

export interface Boxes {
  usd: string;
  lbp: string;
}
export const EMPTY: Boxes = { usd: '', lbp: '' };

/** What the two boxes hold together, in notes. `cash` is null when it is nothing yet, or when one of them is wrong. */
export function readBoxes(boxes: Boxes, rate: number) {
  const u = typedCents(boxes.usd);
  const l = typedLira(boxes.lbp);
  const cash: Cash = { u: u.value ?? 0, l: l.value ?? 0 };
  const isWrong = Boolean(u.problem ?? l.problem);
  return { u, l, isWrong, cash: !isWrong && worth(cash, rate) > 0 ? cash : null };
}

export interface MoneyBoxesProps {
  /** The names of the two: «المبلغ بالدولار», «المبلغ بالليرة» */
  labels: readonly [usd: string, lbp: string];
  value: Boxes;
  onChange: (value: Boxes) => void;
  rate: number;
  /** What to do, when nothing in the boxes says it already */
  error?: string;
  focusHere?: boolean;
}
/**
 * An amount in dollars, in lira or in some of each. Under each box stands what it is in the other currency, and under
 * both what they are together, so that nobody takes the second box for the same amount again.
 */
export function MoneyBoxes({ labels, value, onChange, rate, error, focusHere }: MoneyBoxesProps) {
  const { u, l, cash } = readBoxes(value, rate);
  const total = u.value && l.value && cash ? worth(cash, rate) : 0;
  return (
    <div className="money-boxes">
      <Field
        label={labels[0]}
        big
        inputMode="decimal"
        focusHere={focusHere}
        value={value.usd}
        onChange={(text) => onChange({ ...value, usd: text })}
        hint={u.value ? `= ${lbp(liraOf(u.value, rate))}` : undefined}
        error={u.problem ?? error}
      />
      <Field
        label={labels[1]}
        big
        inputMode="numeric"
        value={value.lbp}
        onChange={(text) => onChange({ ...value, lbp: text })}
        hint={l.value ? `= ${usd(worth({ u: 0, l: l.value }, rate))}` : undefined}
        error={l.problem}
      />
      {total > 0 && (
        <output className="money-boxes__total">
          <span>المجموع</span> <TwoPrices other={lbp(liraOf(total, rate))}>{usd(total)}</TwoPrices>
        </output>
      )}
    </div>
  );
}
