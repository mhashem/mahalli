import { useState, type FormEvent } from 'react';
import { MAX_NAME } from '../../domain/limits.ts';
import { Button, Card, Chips, Field } from '../../ui/index.ts';
import { typedCents } from '../kit/typed.ts';
import { useWrite } from '../kit/useWrite.ts';
import { KINDS, OTHER } from './expenses.ts';

const NOTHING = { kind: KINDS[0]?.id ?? OTHER, other: '', amount: '' };

export function NewExpense() {
  const { write } = useWrite();
  const [typed, setTyped] = useState(NOTHING);
  const [asked, setAsked] = useState(false);
  const amount = typedCents(typed.amount);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setAsked(true);
    if (!amount.value) return;
    const kind = (typed.kind === OTHER && typed.other.trim()) || typed.kind;
    if (!(await write({ type: 'spent', kind, amount: amount.value }, 'تسجّل المصروف'))) return;
    setTyped({ ...NOTHING, kind: typed.kind });
    setAsked(false);
  };
  return (
    <Card title="مصروف جديد">
      <form className="typed-form" onSubmit={save}>
        <Chips
          label="نوع المصروف"
          look="fill"
          options={KINDS}
          value={typed.kind}
          onChange={(kind) => setTyped({ ...typed, kind })}
        />
        {typed.kind === OTHER && (
          <Field
            label="شو هوّي؟"
            maxLength={MAX_NAME}
            value={typed.other}
            onChange={(other) => setTyped({ ...typed, other })}
          />
        )}
        <Field
          label="المبلغ بالدولار"
          big
          inputMode="decimal"
          value={typed.amount}
          onChange={(text) => setTyped({ ...typed, amount: text })}
          error={amount.problem ?? (asked && !amount.value ? 'اكتب المبلغ' : undefined)}
        />
        <Button kind="action" type="submit" className="save" wide>
          سجّل المصروف
        </Button>
      </form>
    </Card>
  );
}
