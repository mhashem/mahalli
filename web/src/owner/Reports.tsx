import { Loaded } from '../app/Loaded.tsx';
import { go } from '../app/router.tsx';
import { useSession } from '../app/session.tsx';
import { useFetch, type Fetched } from '../app/useFetch.ts';
import { dayBars, daysInBar, hourBars, shortUsd } from '../domain/days.ts';
import { cash, usd } from '../domain/money.ts';
import { PAY_NAMES } from '../domain/report.ts';
import { counted, WORDS } from '../domain/words.ts';
import { BarChart, Card, Chips, Facts, Field, KpiStrip, Money, RankList } from '../ui/index.ts';
import { Invoices } from './Invoices.tsx';
import { Page } from './Page.tsx';
import { daysOf, pieces, rangeOf, RANGES, zoneOf } from './text.ts';
import type { Branch, Me, Summary } from './types.ts';

/** The range and the branch are in the address: going back, a reload or a new sign in finds them again. */
export function Reports({ query, branches }: { query: URLSearchParams; branches: Fetched<Branch[]> }) {
  const { me } = useSession<Me>();
  const all = branches.data ?? me.branches;
  const range = rangeOf(query.get('range'));
  const branch = query.get('branch') ?? '';
  const zone = zoneOf(me);
  const { from, to } = daysOf(query, zone);
  const asked = new URLSearchParams({ from, to, ...(branch && { branch }) }).toString();
  const set = (change: Record<string, string>) => {
    const next = new URLSearchParams(query);
    for (const [name, value] of Object.entries(change))
      if (value) next.set(name, value);
      else next.delete(name);
    go(`/owner/reports?${next}`, { replace: true });
  };
  return (
    <Page title="التقارير">
      <div className="own-stack">
        <Chips
          label="أي أيام"
          look="wrap"
          options={RANGES}
          value={range}
          onChange={(id) => set({ range: id })}
        />
        {range === 'days' && (
          <div className="own-days">
            <Field label="من" type="date" max={to} value={from} onChange={(day) => set({ from: day })} />
            <Field label="لحد" type="date" min={from} value={to} onChange={(day) => set({ to: day })} />
          </div>
        )}
        {all.length > 1 && (
          <Chips
            label="أي فرع"
            options={[{ id: '', label: 'كل الفروع' }, ...all.map((b) => ({ id: b.id, label: b.name }))]}
            value={branch}
            onChange={(id) => set({ branch: id })}
          />
        )}
      </div>
      <Numbers asked={asked} />
      <Invoices key={asked} asked={asked} named={all.length > 1 && !branch} zone={zone} />
    </Page>
  );
}

function Numbers({ asked }: { asked: string }) {
  const summary = useFetch<Summary>(`/reports/summary?${asked}`);
  return (
    <Loaded from={summary}>
      {(s) => (
        <>
          <KpiStrip
            items={[
              { label: 'المبيعات', value: usd(s.sales) },
              { label: 'الربح', value: usd(s.profit), note: 'قبل المصاريف' },
              { label: 'الفواتير', value: String(s.count) },
              { label: 'معدّل الفاتورة', value: usd(s.average) },
              { label: 'المصاريف', value: usd(s.spent) },
            ]}
          />
          <div className="own-grid">
            <When summary={s} />
            <Best summary={s} />
            <RankList title="كيف دفعوا" rows={money(s.pay.map((p) => [PAY_NAMES[p.pay], p.sales]))} />
            {s.users.length > 0 && (
              <RankList
                title="مين باع"
                rows={money(s.users.map((u) => [u.name ?? 'حدا مش معروف', u.sales]))}
              />
            )}
            {s.branches.length > 1 && (
              <RankList title="كل فرع شو باع" rows={money(s.branches.map((b) => [b.name, b.sales]))} />
            )}
            <Card title="الصندوق">
              <Facts rows={[{ label: 'سحبوا منو', value: <Money>{cash(s.taken)}</Money> }]} />
            </Card>
          </div>
        </>
      )}
    </Loaded>
  );
}

const money = (all: [label: string, value: number][]) =>
  all.map(([label, value]) => ({ label, value, text: usd(value) })).toSorted((a, b) => b.value - a.value);

function When({ summary: { from, to, days, hours } }: { summary: Summary }) {
  const oneDay = from === to;
  const each = daysInBar(days.length);
  const title = each > 1 ? `كل ${counted(each, WORDS.day)} شو بعنا` : 'كل يوم شو بعنا';
  const bars = oneDay ? hourBars(hours) : dayBars(days);
  return (
    <BarChart
      title={oneDay ? 'أيمتى بعنا' : title}
      heads={[oneDay ? 'من الساعة' : 'من يوم', 'المبيعات']}
      bars={bars.map((b) => ({ ...b, text: b.value ? shortUsd(b.value) : '', exact: usd(b.value) }))}
    />
  );
}

function Best({ summary: { top, others } }: { summary: Summary }) {
  if (top.length === 0) return null;
  const rows = top.map((t) => ({ label: t.name, value: t.qty, text: `${pieces(t.qty)}، ${usd(t.sales)}` }));
  const rest = {
    label: 'الباقي كلو',
    value: others.qty,
    text: `${pieces(others.qty)}، ${usd(others.sales)}`,
  };
  return <RankList title="أكتر شي انباع" rows={others.qty > 0 ? [...rows, rest] : rows} />;
}
