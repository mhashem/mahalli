import { useState } from 'react';
import { Problem } from '../app/Loaded.tsx';
import { useSession } from '../app/session.tsx';
import { useToast } from '../app/ToastHost.tsx';
import { useSending } from '../app/useSending.ts';
import { parseNumber } from '../domain/money.ts';
import { counted, WORDS } from '../domain/words.ts';
import { Button, Card, Field, Sheet } from '../ui/index.ts';
import type { Offer } from './types.ts';

/** How many of the first accounts took the launch offer. With `onEdit`, a way to change it. */
export function OfferCard({ offer, onEdit }: { offer: Offer; onEdit?: () => void }) {
  const { used, limit, discountPct, months } = offer;
  const edit = onEdit && (
    <Button kind="white" onClick={onEdit}>
      غيّر العرض
    </Button>
  );
  if (limit === 0)
    return (
      <Card tone="sun" title="عرض البداية">
        <p>ما في عرض هلّق. أول ما نحط كم محل، بياخدوه مع أول دفعة.</p>
        {edit}
      </Card>
    );
  return (
    <Card tone="sun" title={`أول ${limit} محل بعرض البداية`}>
      <div className="adm-offer adm-stack">
        <p className="adm-offer__used">
          <b>{used}</b> من {limit}
        </p>
        <progress aria-label="كم محل أخد العرض" value={used} max={limit} />
        <p>
          حسم {discountPct}% عن {counted(months, WORDS.month)}، من أول دفعة
        </p>
      </div>
      {edit}
    </Card>
  );
}

interface OfferSheetProps {
  offer: Offer;
  onClose: () => void;
  onChange: (now: Offer) => void;
}
export function OfferSheet({ offer, onClose, onChange }: OfferSheetProps) {
  const { send } = useSession();
  const say = useToast();
  const [limit, setLimit] = useState(offer.limit ? String(offer.limit) : '');
  const [pct, setPct] = useState(offer.limit ? String(offer.discountPct) : '');
  const [months, setMonths] = useState(offer.months ? String(offer.months) : '');
  const [checked, setChecked] = useState(false);
  const saving = useSending(async (change: Omit<Offer, 'used'>) => {
    onChange(await send<Offer>('PATCH', '/admin/offer', change));
    say('تغيّر العرض. اللي أخدوه قبل بيضل إلهن متل ما كان.');
    onClose();
  });
  const save = () => {
    setChecked(true);
    const change = { limit: whole(limit), discountPct: whole(pct), months: whole(months) };
    if (isFull(change)) saving.run(change);
  };
  const need = (typed: string) => (checked && whole(typed) === null ? 'اكتب رقم' : undefined);
  return (
    <Sheet title="عرض البداية" onClose={onClose}>
      <Field
        label="كم محل"
        inputMode="numeric"
        hint={`${offer.used} أخدوه لهلّق. 0 بيوقّفه.`}
        value={limit}
        onChange={setLimit}
        error={need(limit)}
      />
      <Field label="الحسم %" inputMode="numeric" value={pct} onChange={setPct} error={need(pct)} />
      <Field label="كم شهر" inputMode="numeric" value={months} onChange={setMonths} error={need(months)} />
      <Problem text={saving.error?.message} />
      <Button kind="main" disabled={saving.busy} onClick={save}>
        احفظ
      </Button>
    </Sheet>
  );
}
const whole = (typed: string) => {
  const n = parseNumber(typed);
  return n !== null && Number.isInteger(n) ? n : null;
};
type Typed = { limit: number | null; discountPct: number | null; months: number | null };
const isFull = (c: Typed): c is Omit<Offer, 'used'> =>
  c.limit !== null && c.discountPct !== null && c.months !== null;
