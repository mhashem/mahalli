import { useState, type FormEvent } from 'react';
import { useTill } from '../../app/useTill.ts';
import { MAX_NAME } from '../../domain/limits.ts';
import { spend } from '../../domain/payment.ts';
import { Button, Card, Chips, Field } from '../../ui/index.ts';
import { Shortage } from '../drawer/Shortage.tsx';
import { EMPTY, MoneyBoxes, readBoxes } from '../kit/MoneyBoxes.tsx';
import { useWrite } from '../kit/useWrite.ts';
import { KINDS, OTHER } from './expenses.ts';

const NOTHING = { kind: KINDS[0]?.id ?? OTHER, other: '', boxes: EMPTY };

export function NewExpense() {
  const { rate } = useTill().state;
  const { write } = useWrite();
  const [typed, setTyped] = useState(NOTHING);
  const [asked, setAsked] = useState(false);
  const { cash } = readBoxes(typed.boxes, rate);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setAsked(true);
    if (!cash) return;
    const kind = (typed.kind === OTHER && typed.other.trim()) || typed.kind;
    if (!(await write({ type: 'spent', kind, ...spend(cash, rate) }, 'تسجّل المصروف'))) return;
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
        <MoneyBoxes
          labels={['المبلغ بالدولار', 'المبلغ بالليرة']}
          rate={rate}
          value={typed.boxes}
          onChange={(boxes) => setTyped({ ...typed, boxes })}
          error={asked && !cash ? 'اكتب المبلغ' : undefined}
        />
        {cash && <Shortage out={cash} />}
        <Button kind="action" type="submit" className="save" wide>
          سجّل المصروف
        </Button>
      </form>
    </Card>
  );
}
