import { useEffect, useRef, useState } from 'react';
import type { ApiError } from '../data/errors.ts';
import { Loaded, Problem } from '../app/Loaded.tsx';
import { go } from '../app/router.tsx';
import { useSession } from '../app/session.tsx';
import { useToast } from '../app/ToastHost.tsx';
import { useFetch } from '../app/useFetch.ts';
import { useSending } from '../app/useSending.ts';
import { usd } from '../domain/money.ts';
import { counted, date, WORDS } from '../domain/words.ts';
import { Button, Card, Facts, ListRow, Money } from '../ui/index.ts';
import { PaySheet } from './PaySheet.tsx';
import { TermsSheet } from './TermsSheet.tsx';
import { bad, deviceLine, discount, monthly, phone, seen, standing } from './text.ts';
import type { Branch, Detail, Payment } from './types.ts';

interface AccountCardProps {
  id: string;
  onBack: () => void;
  /** The list and the counts are of before */
  onChange: () => void;
}
/** Everything about one account that is ours to know. What it sells is not. */
export function AccountCard({ id, onBack, onChange }: AccountCardProps) {
  const path = `/admin/accounts/${id}`;
  const account = useFetch<Detail>(path);
  const payments = useFetch<Payment[]>(`${path}/payments`);
  const put = (now?: Detail) => {
    if (now) account.put(now);
    else account.reload();
    onChange();
  };
  const paid = (now?: Detail) => {
    put(now);
    payments.reload();
  };
  return (
    <section aria-label="المحل" className="adm-one">
      <Loaded from={account}>
        {(a) => (
          <>
            <Main account={a} onBack={onBack} onChange={put} onPaid={paid} />
            <Branches list={a.branchList} />
            <Card title="الدفعات">
              <Loaded from={payments}>{(list) => <Payments list={list} />}</Loaded>
            </Card>
            <Rest account={a} onChange={put} />
          </>
        )}
      </Loaded>
      {account.error && !account.data && <Button onClick={onBack}>رجوع عالمحلات</Button>}
    </section>
  );
}

interface PartProps {
  account: Detail;
  onChange: (now?: Detail) => void;
}
type MainProps = PartProps & { onBack: () => void; onPaid: (now?: Detail) => void };
function Main({ account: a, onBack, onChange, onPaid }: MainProps) {
  const [sheet, setSheet] = useState<'pay' | 'terms' | null>(null);
  const name = useRef<HTMLHeadingElement>(null);
  useEffect(() => name.current?.focus({ preventScroll: true }), []);
  const close = () => setSheet(null);
  return (
    <Card>
      <div className="adm-one__head">
        <h2 ref={name} tabIndex={-1}>
          {a.name}
        </h2>
        <Button small onClick={onBack}>
          رجوع
        </Button>
      </div>
      {!a.active && <p className="adm-tag">موقّف: صاحبه ما فيه يفوت</p>}
      <Facts
        rows={[
          { label: 'التلفون', value: <bdi>{phone(a.phone)}</bdi> },
          { label: 'الفروع', value: counted(a.branches, WORDS.branch) },
          { label: 'الأشخاص', value: counted(a.users, WORDS.person) },
          { label: 'آخر اتصال', value: <span className={bad(a, 'offline')}>{seen(a.lastSeenAt)}</span> },
          { label: 'عمليات ناطرة عنده', value: <span className={bad(a, 'unsent')}>{a.pending}</span> },
          { label: 'الاشتراك', value: <span className={bad(a, 'late')}>{standing(a.subscription)}</span> },
          { label: 'الخطة', value: a.subscription.plan?.name ?? 'بلا خطة' },
          { label: 'الحسم', value: discount(a.subscription) },
          { label: 'المتوقّع بالشهر', value: <Money>{monthly(a.subscription)}</Money> },
        ]}
      />
      <Button kind="main" onClick={() => setSheet('pay')}>
        سجّل دفعة
      </Button>
      <Button onClick={() => setSheet('terms')}>غيّر الاشتراك</Button>
      <p className="mh-meta">مبيعات المحل ما بتبيّن هون. هيدي لصاحبه بس.</p>
      {sheet === 'pay' && <PaySheet account={a} onClose={close} onChange={onPaid} />}
      {sheet === 'terms' && <TermsSheet account={a} onClose={close} onChange={onChange} />}
    </Card>
  );
}

function Branches({ list }: { list: Branch[] }) {
  return (
    <Card title="الفروع والأجهزة">
      {list.map((b) => (
        <div key={b.id} className="adm-branch">
          <h3>
            {b.name}
            {b.area && <span className="mh-meta">، {b.area}</span>}
            {!b.active && <span className="mh-meta"> (مسكّر)</span>}
          </h3>
          {b.devices.length === 0 && <p className="mh-meta">بلا أجهزة بعد</p>}
          {b.devices.map((d) => (
            <p key={d.id} className="adm-branch__device">
              {d.name}
              <span className="mh-meta">{deviceLine(d)}</span>
            </p>
          ))}
        </div>
      ))}
    </Card>
  );
}

function Payments({ list }: { list: Payment[] }) {
  if (list.length === 0) return <p className="mh-meta">ما في دفعات بعد</p>;
  return (
    <div className="adm-rows">
      {list.map((p) => (
        <ListRow
          key={p.id}
          title={`عن ${counted(p.months, WORDS.month)}، لحد ${date(p.paidUntil)}`}
          meta={[date(p.at), p.by, p.note].filter(Boolean).join(' · ')}
          value={<Money>{usd(p.amountCents)}</Money>}
        />
      ))}
    </div>
  );
}

function Rest({ account: a, onChange }: PartProps) {
  const { send } = useSession();
  const say = useToast();
  const turn = async (active: boolean) =>
    onChange(await send<Detail>('PATCH', `/admin/accounts/${a.id}`, { active }));
  const turning = useSending(async (active: boolean) => {
    await turn(active);
    const back = () => void turn(!active).catch((e: ApiError) => say(e.message));
    say(active ? `رجع ${a.name}` : `توقّف ${a.name}`, back);
  });
  return (
    <Card>
      <Button onClick={() => go(`/admin/audit?account=${a.id}`)}>شوف سجل هالمحل</Button>
      <Button
        kind={a.active ? 'danger' : 'ok'}
        disabled={turning.busy}
        onClick={() => turning.run(!a.active)}
      >
        {a.active ? 'وقّف المحل' : 'رجّع المحل'}
      </Button>
      <p className="mh-meta">التوقيف بيمنع صاحبه يفوت عالبوابة. البيع عنده بيضل ماشي.</p>
      <Problem text={turning.error?.message} />
    </Card>
  );
}
