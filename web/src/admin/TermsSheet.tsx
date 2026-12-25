import { useState } from 'react';
import type { ApiError } from '../data/errors.ts';
import { Loaded, Problem } from '../app/Loaded.tsx';
import { useSession } from '../app/session.tsx';
import { useToast } from '../app/ToastHost.tsx';
import { useFetch } from '../app/useFetch.ts';
import { useSending } from '../app/useSending.ts';
import { parseNumber, usd } from '../domain/money.ts';
import { counted, WORDS } from '../domain/words.ts';
import { Button, Chips, Field, Money, Sheet } from '../ui/index.ts';
import type { Detail, Plan, Subscription } from './types.ts';

interface Change {
  planId?: string;
  discountPct?: number;
  discountUntil?: number;
}
const two = (n: number) => String(n).padStart(2, '0');
/** Between a moment and what a date box holds: `2026-04-09`. A discount lasts to the end of its day. */
const toBox = (at: number) => {
  const d = new Date(at);
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
};
const endOf = (box: string) => {
  const [year = 0, month = 1, day = 1] = box.split('-').map(Number);
  return new Date(year, month - 1, day + 1).getTime() - 1;
};

/** What to send to have the old terms again. Null when that cannot be: an account does not go back to no plan. */
function backTo(old: Subscription, change: Change): Change | null {
  if (change.planId && !old.plan) return null;
  return {
    ...(change.planId && { planId: old.plan?.id }),
    ...(change.discountPct !== undefined && { discountPct: 0, ...discountOf(old) }),
  };
}
const discountOf = ({ discount: d }: Subscription) => d && { discountPct: d.pct, discountUntil: d.until };

interface TermsProps {
  account: Detail;
  onClose: () => void;
  onChange: (now: Detail) => void;
}
/** The plan and the discount of one account. */
export function TermsSheet({ account, onClose, onChange }: TermsProps) {
  const plans = useFetch<Plan[]>('/admin/plans');
  return (
    <Sheet title={`اشتراك ${account.name}`} onClose={onClose}>
      <Loaded from={plans}>
        {(list) => <Form plans={list} account={account} onClose={onClose} onChange={onChange} />}
      </Loaded>
    </Sheet>
  );
}

function Form({ plans, account, onClose, onChange }: TermsProps & { plans: Plan[] }) {
  const { send } = useSession();
  const say = useToast();
  const old = account.subscription;
  const [plan, setPlan] = useState(old.plan?.id ?? '');
  const [pct, setPct] = useState(old.discount ? String(old.discount.pct) : '');
  const [until, setUntil] = useState(old.discount ? toBox(old.discount.until) : '');
  const [wrong, setWrong] = useState<{ pct?: string; until?: string }>({});

  const patch = async (change: Change) =>
    onChange(await send<Detail>('PATCH', `/admin/accounts/${account.id}/subscription`, change));
  const saving = useSending(async (change: Change) => {
    await patch(change);
    const back = backTo(old, change);
    say(
      `تغيّر اشتراك ${account.name}`,
      back ? () => void patch(back).catch((e: ApiError) => say(e.message)) : undefined,
    );
    onClose();
  });
  const save = () => {
    const read = readDiscount(old, pct, until);
    setWrong(read.wrong ?? {});
    if (!read.change) return;
    const change = { ...(plan !== (old.plan?.id ?? '') && { planId: plan }), ...read.change };
    if (Object.keys(change).length) saving.run(change);
    else onClose();
  };
  const offered = plans.filter((p) => p.active || p.id === old.plan?.id);
  const chosen = plans.find((p) => p.id === plan);
  return (
    <>
      <PlanChips plans={offered} value={plan} onChange={setPlan} />
      {chosen && <Sum plan={chosen} account={account} />}
      <Field
        label="الحسم %"
        inputMode="numeric"
        hint="فاضي أو 0: بلا حسم"
        value={pct}
        onChange={setPct}
        error={wrong.pct}
      />
      <Field label="لأي يوم" type="date" value={until} onChange={setUntil} error={wrong.until} />
      <Problem text={saving.error?.message} />
      <Button kind="main" disabled={saving.busy} onClick={save}>
        احفظ
      </Button>
    </>
  );
}

function PlanChips({
  plans,
  value,
  onChange,
}: {
  plans: Plan[];
  value: string;
  onChange: (id: string) => void;
}) {
  if (plans.length === 0) return <p>ما في خطط بعد. زيد وحدة من «الاشتراكات».</p>;
  const options = plans.map((p) => ({ id: p.id, label: p.name }));
  return <Chips label="الخطة" look="fill" options={options} value={value} onChange={onChange} />;
}

/** How the plan's price is made for this account. The server works out the amount itself. */
function Sum({ plan, account }: { plan: Plan; account: Detail }) {
  return (
    <p className="mh-meta">
      ثابت <Money>{usd(plan.baseCents)}</Money>، و<Money>{usd(plan.perBranchCents)}</Money> عن كل فرع (
      {counted(account.branches, WORDS.branch)})، و<Money>{usd(plan.perUserCents)}</Money> عن كل شخص (
      {counted(account.users, WORDS.person)})
    </p>
  );
}

/** Nothing typed is no discount. Null when it is not a percent. */
function readPct(typed: string): number | null {
  const pct = typed.trim() === '' ? 0 : parseNumber(typed);
  return pct !== null && Number.isInteger(pct) && pct <= 100 ? pct : null;
}
function readDiscount({ discount: old }: Subscription, typed: string, until: string) {
  const pct = readPct(typed);
  if (pct === null) return { wrong: { pct: 'اكتب رقم من 0 لـ 100' } };
  if (pct === 0) return { change: old ? { discountPct: 0 } : {} };
  if (!until) return { wrong: { until: 'اكتب لأي يوم الحسم' } };
  const same = old?.pct === pct && toBox(old.until) === until;
  if (same) return { change: {} };
  if (endOf(until) < Date.now()) return { wrong: { until: 'هاليوم مرق. اكتب يوم بعده' } };
  return { change: { discountPct: pct, discountUntil: endOf(until) } };
}
