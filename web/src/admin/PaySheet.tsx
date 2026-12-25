import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../data/errors.ts';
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
/** The server may have it already */
const isUnsure = (e: ApiError) => e.status === 0 || e.status >= 500;

interface PaySheetProps {
  account: Account;
  onClose: () => void;
  /** The payment is written, or may be: ask the server again */
  onChange: (now?: Detail) => void;
}
export function PaySheet({ account, onClose, onChange }: PaySheetProps) {
  // one for as long as the sheet is open: sent twice, it is still one payment
  const [id] = useState(() => crypto.randomUUID());
  const [months, setMonths] = useState(1);
  const [typed, setTyped] = useState<string | null>(null);
  const [note, setNote] = useState('');
  const [missing, setMissing] = useState(false);

  const each = account.subscription.monthlyCents;
  const amount = typed ?? (each ? String((each * months) / 100) : '');
  const paying = usePaying({ account, onClose, onChange });
  const { error, busy } = paying;
  const unsure = error !== null && isUnsure(error); // then what was sent must stay as it was
  const close = () => {
    onClose();
    if (unsure) onChange();
  };
  const pay = () => {
    const cents = parseCents(amount);
    setMissing(cents === null);
    if (cents !== null) paying.run({ id, amountCents: cents, months, note });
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
          error={missing ? 'اكتب المبلغ، متل 16.50' : undefined}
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

interface Sent {
  id: string;
  amountCents: number;
  months: number;
  note: string;
}
/** Sends it, and says how it ended also when the sheet was closed before the answer. */
function usePaying({ account, onClose, onChange }: PaySheetProps) {
  const { send } = useSession();
  const say = useToast();
  const open = useIsOpen();
  const failed = (e: unknown) => {
    if (open.current || !(e instanceof ApiError) || e.isRefusal) return; // the sheet or the sign in says it
    const unknown = `ما منعرف إذا وصلت دفعة ${account.name}. شوف دفعاته قبل ما تسجّلها كمان مرة.`;
    say(isUnsure(e) ? unknown : `ما تسجّلت دفعة ${account.name}. ${e.message}`);
    onChange();
  };
  return useSending(async (sent: Sent) => {
    const now = await send<Detail>('POST', `/admin/accounts/${account.id}/payments`, sent).catch(
      (e: unknown) => {
        failed(e);
        throw e;
      },
    );
    say(`تسجّلت الدفعة، ${usd(sent.amountCents)}`);
    if (open.current) onClose(); // or it would close what was opened after it
    onChange(now);
  });
}

/** False once the sheet is gone, also by the browser's way back. */
function useIsOpen() {
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => void (open.current = false);
  }, []);
  return open;
}
