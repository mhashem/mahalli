import { useState, type FormEvent } from 'react';
import { Button, Field, Sheet } from '../../ui/index.ts';
import { SCANNED, useNoScan } from '../scan/useScanner.ts';
import type { Read } from './typed.ts';

export interface AmountSheetProps {
  title: string;
  label: string;
  /** What the button does: «سجّل الدفعة» */
  action: string;
  read: Read;
  /** Why this number cannot be, when it is a good one otherwise */
  tooMuch?: (n: number) => string | undefined;
  onDone: (n: number) => void;
  onClose: () => void;
}
/** One number, for when no key has it. */
export function AmountSheet({ title, label, action, read, tooMuch, onDone, onClose }: AmountSheetProps) {
  const [text, setText] = useState('');
  const [asked, setAsked] = useState(false);
  const [scanned, setScanned] = useState(false);
  useNoScan(() => () => {
    setText(text);
    setScanned(true);
  });
  const type = (next: string) => {
    setText(next);
    setScanned(false);
  };
  const typed = read(text);
  const problem = typed.problem ?? (typed.value ? tooMuch?.(typed.value) : undefined);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    setAsked(true);
    if (problem || !typed.value) return;
    onDone(typed.value);
  };
  return (
    <Sheet title={title} onClose={onClose}>
      <form className="typed-form" onSubmit={submit}>
        <Field
          label={label}
          big
          focusHere
          inputMode="decimal"
          value={text}
          onChange={type}
          error={(scanned ? SCANNED : problem) ?? (asked && !typed.value ? 'اكتب الرقم' : undefined)}
        />
        <Button kind="main" type="submit" wide>
          {action}
        </Button>
      </form>
    </Sheet>
  );
}
