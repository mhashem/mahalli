import { useState } from 'react';
import { Problem } from '../app/Loaded.tsx';
import { useSession } from '../app/session.tsx';
import { useToast } from '../app/ToastHost.tsx';
import { useSending } from '../app/useSending.ts';
import { parseCents } from '../domain/money.ts';
import { Button, Field, Sheet, Switch } from '../ui/index.ts';
import type { Plan } from './types.ts';

const PRICES = [
  { id: 'baseCents', label: 'ثابت بالشهر، بالدولار' },
  { id: 'perBranchCents', label: 'عن كل فرع' },
  { id: 'perUserCents', label: 'عن كل شخص' },
] as const;
type Price = (typeof PRICES)[number]['id'];

interface PlanSheetProps {
  /** Null for a new one */
  plan: Plan | null;
  onClose: () => void;
  onChange: () => void;
}
export function PlanSheet({ plan, onClose, onChange }: PlanSheetProps) {
  const { send } = useSession();
  const say = useToast();
  const [name, setName] = useState(plan?.name ?? '');
  const [active, setActive] = useState(plan?.active ?? true);
  const start = (id: Price) => (plan ? String(plan[id] / 100) : '');
  const [typed, setTyped] = useState<Record<Price, string>>({
    baseCents: start('baseCents'),
    perBranchCents: start('perBranchCents'),
    perUserCents: start('perUserCents'),
  });
  const [checked, setChecked] = useState(false);
  const saving = useSending(async () => {
    const prices = Object.fromEntries(PRICES.map(({ id }) => [id, parseCents(typed[id])]));
    if (plan) await send('PATCH', `/admin/plans/${plan.id}`, { name, active, ...prices });
    else await send('POST', '/admin/plans', { name, ...prices });
    say(plan ? `تغيّرت خطة ${name}` : `انزادت خطة ${name}`);
    onChange();
    onClose();
  });
  const save = () => {
    setChecked(true);
    if (name.trim() && PRICES.every(({ id }) => parseCents(typed[id]) !== null)) saving.run();
  };
  const need = (missing: boolean, text: string) => (checked && missing ? text : undefined);
  return (
    <Sheet title={plan ? `خطة ${plan.name}` : 'خطة جديدة'} onClose={onClose}>
      <Field
        label="الاسم"
        maxLength={80}
        focusHere={!plan}
        value={name}
        onChange={setName}
        error={need(!name.trim(), 'اكتب الاسم')}
      />
      {PRICES.map(({ id, label }) => (
        <Field
          key={id}
          label={label}
          inputMode="decimal"
          value={typed[id]}
          onChange={(text) => setTyped((now) => ({ ...now, [id]: text }))}
          error={need(parseCents(typed[id]) === null, 'اكتب المبلغ متل 16.50، أو 0')}
        />
      ))}
      {plan && (
        <>
          <Switch checked={active} onChange={setActive}>
            فينا نعطيها لمحلات جديدة
          </Switch>
          <p className="mh-meta">السعر الجديد بيمشي فوراً على كل محل عنده هالخطة.</p>
        </>
      )}
      <Problem text={saving.error?.message} />
      <Button kind="main" disabled={saving.busy} onClick={save}>
        احفظ
      </Button>
    </Sheet>
  );
}
