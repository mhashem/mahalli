import { useState, type FormEvent, type ReactNode } from 'react';
import { Button, Card, Field } from '../../ui/index.ts';
import { typedCents, typedLira, type Typed } from '../kit/typed.ts';
import { useWrite } from '../kit/useWrite.ts';

export interface CountProps {
  onTyping: () => void;
  /** With the time of the closing */
  onClosed: (at: number) => void;
  /** What came of the last count */
  children: ReactNode;
}
/** The drawer is counted and closed. What was found is what the next shift opens with. */
export function Count({ onTyping, onClosed, children }: CountProps) {
  const { write } = useWrite();
  const [text, setText] = useState({ usd: '', lbp: '' });
  const [asked, setAsked] = useState(false);
  const [u, l] = [typedCents(text.usd), typedLira(text.lbp)];
  const type = (coin: keyof typeof text) => (value: string) => {
    setText((t) => ({ ...t, [coin]: value }));
    onTyping();
  };
  // an empty box is not zero: someone forgot to count it
  const problem = (typed: Typed) =>
    typed.problem ?? (asked && typed.value === null ? 'اكتب 0 إذا ما في' : undefined);
  const close = async (e: FormEvent) => {
    e.preventDefault();
    setAsked(true);
    if (u.value === null || l.value === null) return;
    const body = { type: 'shiftClosed', countedU: u.value, countedL: l.value } as const;
    const event = await write(body, 'تسكّرت الوردية');
    if (!event) return;
    setText({ usd: '', lbp: '' });
    setAsked(false);
    onClosed(event.at);
  };
  return (
    <Card title="عدّ الصندوق">
      <p className="drawer__how">اكتب اللي لقيته، والبرنامج بيقارن.</p>
      <form className="typed-form" onSubmit={close}>
        <Field
          label="دولار"
          big
          inputMode="decimal"
          value={text.usd}
          onChange={type('usd')}
          error={problem(u)}
        />
        <Field
          label="ليرة"
          big
          inputMode="numeric"
          value={text.lbp}
          onChange={type('lbp')}
          error={problem(l)}
        />
        <Button kind="action" type="submit" className="drawer__close" wide disabled={!text.usd && !text.lbp}>
          سكّر الوردية
        </Button>
      </form>
      {children}
    </Card>
  );
}
