import { useState, type FormEvent } from 'react';
import { useTill } from '../../app/useTill.ts';
import { MAX_NAME } from '../../domain/limits.ts';
import type { Customer } from '../../domain/state.ts';
import { Button, Field, Sheet } from '../../ui/index.ts';
import { useWrite } from '../kit/useWrite.ts';
import { SCANNED, useNoScan } from '../scan/useScanner.ts';
import { sameName } from './debts.ts';

export interface NameSheetProps {
  /** Nobody: a new customer */
  customer?: Customer;
  onSaved?: (id: string) => void;
  onClose: () => void;
}
/** A new customer, or another name for one. */
export function NameSheet({ customer, onSaved, onClose }: NameSheetProps) {
  const { newest } = useTill();
  const { write } = useWrite();
  const [name, setName] = useState(customer?.name ?? '');
  const [problem, setProblem] = useState<string>();
  useNoScan(() => () => {
    setName(name);
    setProblem(SCANNED);
  });
  const save = async (e: FormEvent) => {
    e.preventDefault();
    const text = name.trim();
    if (!text) return setProblem('اكتب الاسم');
    const other = sameName(newest().customers, text);
    if (other && other.id !== customer?.id) return setProblem('في زبون بهالاسم. زيد عليه شي ليتميّز.');
    const customerId = customer?.id ?? crypto.randomUUID();
    onClose(); // a toast is behind an open sheet
    if (await write({ type: 'customerSaved', customerId, name: text }, 'انحفظ')) onSaved?.(customerId);
  };
  const type = (text: string) => {
    setProblem(undefined);
    setName(text);
  };
  return (
    <Sheet title={customer ? 'غيّر الاسم' : 'زبون جديد'} onClose={onClose}>
      <form className="typed-form" onSubmit={save}>
        <Field label="الاسم" value={name} onChange={type} maxLength={MAX_NAME} error={problem} focusHere />
        <Button kind="main" type="submit" wide>
          احفظ
        </Button>
      </form>
    </Sheet>
  );
}
