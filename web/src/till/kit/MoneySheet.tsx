import { useState, type FormEvent, type ReactNode } from 'react';
import type { Cash } from '../../domain/money.ts';
import { Button, Sheet } from '../../ui/index.ts';
import { SCANNED, useNoScan } from '../scan/useScanner.ts';
import { EMPTY, MoneyBoxes, readBoxes, type MoneyBoxesProps } from './MoneyBoxes.tsx';

export interface MoneySheetProps extends Pick<MoneyBoxesProps, 'labels' | 'rate'> {
  title: string;
  /** What the button does: «سجّل الدفعة» */
  action: string;
  /** What comes of it, said while they type. Null: nothing is typed yet */
  renderOutcome?: (cash: Cash | null) => ReactNode;
  /** Other boxes under the two */
  children?: ReactNode;
  onDone: (cash: Cash) => void;
  onClose: () => void;
}
/** Asks for money in dollars, in lira or in both. */
export function MoneySheet({
  title,
  labels,
  rate,
  action,
  renderOutcome,
  children,
  onDone,
  onClose,
}: MoneySheetProps) {
  const [boxes, setBoxes] = useState(EMPTY);
  const [problem, setProblem] = useState<string>();
  useNoScan(() => () => {
    setBoxes(boxes);
    setProblem(SCANNED);
  });
  const { cash, isWrong } = readBoxes(boxes, rate);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (cash) onDone(cash);
    else if (!isWrong) setProblem('اكتب المبلغ');
  };
  const type = (next: typeof boxes) => {
    setBoxes(next);
    setProblem(undefined);
  };
  return (
    <Sheet title={title} onClose={onClose}>
      <form className="typed-form" onSubmit={submit}>
        <MoneyBoxes labels={labels} rate={rate} value={boxes} onChange={type} error={problem} focusHere />
        {children}
        {renderOutcome?.(cash)}
        <Button kind="main" type="submit" wide>
          {action}
        </Button>
      </form>
    </Sheet>
  );
}
