import { useState, type ReactNode } from 'react';
import { Problem } from '../app/Loaded.tsx';
import { go } from '../app/router.tsx';
import { useSending } from '../app/useSending.ts';
import { call } from '../data/api.ts';
import { Button, Card, Field } from '../ui/index.ts';
import { openingOf, OpeningFields, startOpening, type Opening } from './Opening.tsx';
import type { Me } from './types.ts';

const STEPS = [1, 2, 3];
interface Form extends Opening {
  account: string;
  area: string;
  name: string;
  phone: string;
  password: string;
}
const EMPTY: Form = { account: '', area: '', name: '', phone: '', password: '', ...startOpening };

/** What each question still needs. Nothing when it is answered. */
const missing = (step: number, f: Form): Partial<Record<keyof Form, string>> => {
  if (step === 1)
    return {
      ...(!f.account.trim() && { account: 'اكتب اسم المحل' }),
      ...(!f.area.trim() && { area: 'اكتب المنطقة أو الشارع' }),
    };
  if (step === 2) return openingOf(f).wrong;
  return {
    ...(!f.name.trim() && { name: 'اكتب اسمك' }),
    ...(!f.phone.trim() && { phone: 'اكتب رقم تلفونك' }),
    ...([...f.password].length < 8 && { password: 'اكتب 8 أحرف أو أكتر' }),
  };
};
const answered = (step: number, f: Form) => Object.keys(missing(step, f)).length === 0;

/** Three questions, one on each screen; the step is in the address, so the phone's own back button works. */
export function SignUp({ step: asked, enter }: { step: number; enter: (me: unknown) => void }) {
  const [form, setForm] = useState(EMPTY);
  const [checked, setChecked] = useState(0);
  // after a reload the answers are gone: start from the first that is missing
  const step = STEPS.find((s) => s >= asked || !answered(s, form)) ?? 3;
  const set = (change: Partial<Form>) => setForm((f) => ({ ...f, ...change }));
  const opening = useSending(async () => {
    const { account, name, phone, password, area } = form;
    const branch = { name: area.trim(), area: area.trim(), ...openingOf(form).values };
    const me = await call<Me>('POST', '/signup', { body: { account, name, phone, password, branch } });
    // the shop is of no use before it has a till: that comes next
    go(`/owner/branches/${me.branches[0]?.id}/till`, { replace: true });
    enter(me);
  });
  const next = () => {
    setChecked(step);
    if (!answered(step, form)) return;
    if (step < 3) go(`/owner/signup?step=${step + 1}`);
    else opening.run();
  };
  const wrong = checked >= step ? missing(step, form) : {};
  const back = () => go(step === 1 ? '/owner' : `/owner/signup?step=${step - 1}`);
  return (
    <main className="own-start">
      <div className="own-start__head">
        <p className="mh-hidden">
          سؤال {step} من {STEPS.length}
        </p>
        {STEPS.map((s) => (
          <i key={s} className={s === step ? 'now' : s < step ? 'done' : undefined} />
        ))}
        <Button kind="white" onClick={back}>
          رجوع
        </Button>
      </div>
      <form
        key={step}
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          next();
        }}
      >
        <Question step={step}>
          {step === 1 && <Shop form={form} set={set} wrong={wrong} />}
          {step === 2 && <OpeningFields value={form} onChange={set} wrong={wrong} />}
          {step === 3 && <You form={form} set={set} wrong={wrong} />}
          <Problem text={opening.error?.message} />
          <Button kind="main" type="submit" disabled={opening.busy}>
            {step === 3 ? 'افتح المحل' : 'كمّل'}
          </Button>
        </Question>
      </form>
    </main>
  );
}

const QUESTIONS = ['شو اسم محلك؟', 'قدّيش الدولار اليوم؟', 'ومين إنت؟'];
const Question = ({ step, children }: { step: number; children: ReactNode }) => (
  <>
    <h1 className="mh-question">{QUESTIONS[step - 1]}</h1>
    <Card>{children}</Card>
  </>
);

interface PartProps {
  form: Form;
  set: (change: Partial<Form>) => void;
  wrong: Partial<Record<keyof Form, string>>;
}
const Shop = ({ form, set, wrong }: PartProps) => (
  <>
    <Field
      label="اسم المحل"
      maxLength={80}
      focusHere
      value={form.account}
      onChange={(account) => set({ account })}
      error={wrong.account}
    />
    <Field
      label="وين المحل؟"
      hint="المنطقة أو الشارع. إذا عندك فروع تانية، منزيدها بعدين."
      maxLength={80}
      value={form.area}
      onChange={(area) => set({ area })}
      error={wrong.area}
    />
  </>
);
const You = ({ form, set, wrong }: PartProps) => (
  <>
    <Field
      label="اسمك"
      autoComplete="name"
      maxLength={80}
      focusHere
      value={form.name}
      onChange={(name) => set({ name })}
      error={wrong.name}
    />
    <Field
      label="رقم التلفون"
      hint="فيه بتفوت لهون من أي تلفون"
      type="tel"
      autoComplete="username"
      value={form.phone}
      onChange={(phone) => set({ phone })}
      error={wrong.phone}
    />
    <Field
      label="كلمة السر"
      hint="8 أحرف أو أكتر"
      type="password"
      autoComplete="new-password"
      value={form.password}
      onChange={(password) => set({ password })}
      error={wrong.password}
    />
  </>
);
