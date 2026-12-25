import { useState, type FormEvent } from 'react';
import { useTill } from '../../app/useTill.ts';
import { MAX_NAME } from '../../domain/limits.ts';
import type { Customer } from '../../domain/state.ts';
import { Button, Field, Sheet } from '../../ui/index.ts';
import { EMPTY, MoneyBoxes, readBoxes } from '../kit/MoneyBoxes.tsx';
import { useWrite } from '../kit/useWrite.ts';
import { SCANNED, useNoScan } from '../scan/useScanner.ts';
import { debtBefore, sameName } from './debts.ts';

export interface NameSheetProps {
  /** Nobody: a new customer */
  customer?: Customer;
  onSaved?: (id: string) => void;
  onClose: () => void;
}
/** A new customer, with what they owe already if they do, or another name for one. */
export function NameSheet({ customer, onSaved, onClose }: NameSheetProps) {
  const { newest, state } = useTill();
  const { write } = useWrite();
  const [name, setName] = useState(customer?.name ?? '');
  const [boxes, setBoxes] = useState(EMPTY);
  const [problem, setProblem] = useState<string>();
  useNoScan(() => () => {
    setName(name);
    setBoxes(boxes);
    setProblem(SCANNED);
  });
  const nameProblem = (text: string): string | null => {
    if (!text) return 'اكتب الاسم';
    const other = sameName(newest().customers, text);
    return other && other.id !== customer?.id ? 'في زبون بهالاسم. زيد عليه شي ليتميّز.' : null;
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const text = name.trim();
    const wrong = nameProblem(text);
    if (wrong) return setProblem(wrong);
    const customerId = customer?.id ?? crypto.randomUUID();
    const { cash: owed, isWrong } = readBoxes(boxes, state.rate);
    if (isWrong) return;
    onClose(); // a toast is behind an open sheet
    const named = { type: 'customerSaved', customerId, name: text } as const;
    const written = owed
      ? write(...debtBefore(customerId, owed, state.rate), [named])
      : write(named, 'انحفظ');
    if (await written) onSaved?.(customerId);
  };
  const type = (text: string) => {
    setProblem(undefined);
    setName(text);
  };
  return (
    <Sheet title={customer ? 'غيّر الاسم' : 'زبون جديد'} onClose={onClose}>
      <form className="typed-form" onSubmit={save}>
        <Field label="الاسم" value={name} onChange={type} maxLength={MAX_NAME} error={problem} focusHere />
        {!customer && (
          <fieldset className="debts__before">
            <legend>عليه شي من قبل؟</legend>
            <MoneyBoxes
              labels={['بالدولار', 'بالليرة']}
              value={boxes}
              onChange={setBoxes}
              rate={state.rate}
            />
          </fieldset>
        )}
        <Button kind="main" type="submit" wide>
          احفظ
        </Button>
      </form>
    </Sheet>
  );
}
