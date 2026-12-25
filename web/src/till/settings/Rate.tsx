import { useState, type FormEvent } from 'react';
import { useTill } from '../../app/useTill.ts';
import { lbp } from '../../domain/money.ts';
import { Button, Card, Field } from '../../ui/index.ts';
import { typedRate } from '../kit/typed.ts';
import { useWrite } from '../kit/useWrite.ts';

/** Saved by a button: while someone types 90000 the shop would else sell at 9, 90 and 900 lira. */
export function Rate({ rate }: { rate: number }) {
  const { newest } = useTill();
  const { writeAll } = useWrite();
  const [text, setText] = useState(String(rate));
  const [asked, setAsked] = useState(false);
  const { value, problem } = typedRate(text);
  const save = (e: FormEvent) => {
    e.preventDefault();
    setAsked(true);
    if (value === null) return;
    const old = newest().rate;
    if (value === old) return setText(String(old));
    // the log takes back no rate, so the old one is set again
    void writeAll([{ type: 'rateSet', rate: value }], `صار الدولار بـ ${lbp(value)}`, () => [
      { type: 'rateSet', rate: old },
    ]);
  };
  return (
    <Card title="سعر الصرف">
      <form className="typed-form" onSubmit={save}>
        <Field
          label="قديش الدولار بالليرة"
          big
          inputMode="numeric"
          value={text}
          onChange={setText}
          error={problem ?? (asked && value === null ? 'اكتب السعر' : undefined)}
        />
        <p className="settings__note">بيتغيّر فوراً على كل الأسعار. الفواتير القديمة بتبقى متل ما هي.</p>
        <Button kind="action" type="submit" className="save" wide disabled={value === rate}>
          احفظ السعر
        </Button>
      </form>
    </Card>
  );
}
