import { useState } from 'react';
import { Problem } from '../app/Loaded.tsx';
import { useSession } from '../app/session.tsx';
import { useToast } from '../app/ToastHost.tsx';
import { useSending } from '../app/useSending.ts';
import { parseCents, usd } from '../domain/money.ts';
import { counted, WORDS } from '../domain/words.ts';
import { Button, Chips, Field, Sheet } from '../ui/index.ts';
import { monthly, standing } from './text.ts';
import type { Account, Detail } from './types.ts';

const MONTHS = [1, 3, 6, 12].map((id) => ({ id, label: id === 12 ? 'سنة' : counted(id, WORDS.month) }));

const UNSURE = 'ما منعرف إذا وصلت. جرّب كمان مرة، ما بتنحسب مرتين.';

interface PaySheetProps {
  account: Account;
  onClose: () => void;
  /** The payment is written, or may be: ask the server again */
  onChange: (now?: Detail) => void;
}
export function PaySheet({ account, onClose, onChange }: PaySheetProps) {
  const { send } = useSession();
  const say = useToast();
  // one for as long as the sheet is open: sent twice, it is still one payment
  const [id] = useState(() => crypto.randomUUID());
  const [months, setMonths] = useState(1);
  const [typed, setTyped] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [missing, setMissing] = useState(false);

  const each = account.subscription.monthlyCents;
  const amount = typed ?? (each ? String((each * months) / 100) : '');
  const paying = useSending(async (amountCents: number) => {
    const body = { id, amountCents, months, note };
    const now = await send<Detail>('POST', `/admin/accounts/${account.id}/payments`, body);
    say(`تسجّلت الدفعة، ${usd(amountCents)}`);
    onClose();
    onChange(now);
  });
  const { error, busy } = paying;
  // the server may have it already, so what was sent must stay as it was
  const unsure = error !== null && (error.status === 0 || error.status >= 500);
  const close = () => {
    onClose();
    if (unsure) onChange();
  };
  const pay = () => {
    const cents = parseCents(amount);
    setMissing(cents === null);
    if (cents !== null) paying.run(cents);
  };
  const still = busy || unsure;
  return (
    <Sheet title={`دفعة من ${account.name}`} onClose={close}>
      <p>
        {standing(account.subscription)}. بالشهر: {monthly(account.subscription)}
      </p>
      <fieldset className="adm-form" disabled={still}>
        <Chips label="عن كم شهر" look="fill" options={MONTHS} value={months} onChange={setMonths} />
        <Field
          label="المبلغ بالدولار"
          inputMode="decimal"
          big
          value={amount}
          onChange={setTyped}
          error={missing ? 'اكتب المبلغ' : undefined}
        />
        <Field
          label="ملاحظة"
          hint="كاش، تحويل، مين دفع. مش ضرورية."
          maxLength={80}
          value={note}
          onChange={setNote}
        />
      </fieldset>
      <Problem text={unsure ? UNSURE : error?.message} />
      <Button kind="main" disabled={busy} onClick={pay}>
        {unsure ? 'جرّب كمان مرة' : 'سجّل الدفعة'}
      </Button>
    </Sheet>
  );
}
