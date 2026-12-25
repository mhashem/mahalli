import { useMemo, useState } from 'react';
import { useNow } from '../../app/useNow.ts';
import { useTill } from '../../app/useTill.ts';
import { report, toCsv, type Period } from '../../domain/report.ts';
import { BarChart, Button, Card, Chips, Facts, KpiStrip, Money, RankList } from '../../ui/index.ts';
import { useNames } from '../kit/names.ts';
import { download } from './download.ts';
import { bars, CHART, kpis, lists, PERIODS } from './view.ts';
import './reports.css';

export default function Reports() {
  const { state } = useTill();
  const nameOf = useNames();
  const [period, setPeriod] = useState<Period>('day');
  const now = useNow(state);
  const shown = useMemo(() => report(state, period, now), [state, period, now]);
  const save = () => {
    download(toCsv(state, shown, nameOf), now);
  };
  return (
    <div className="reports">
      <div className="reports__top">
        <Chips label="المدة" look="wrap" options={PERIODS} value={period} onChange={setPeriod} />
        <Button small kind="white" onClick={save}>
          نزّل Excel
        </Button>
      </div>
      <KpiStrip items={kpis(shown)} />
      <div className="reports__row reports__row--chart">
        <BarChart title={CHART[period]} bars={bars(shown)} />
        {shown.top.length > 0 ? (
          <RankList title="أكتر شي انباع" rows={shown.top.map((t) => ({ label: t.name, value: t.qty }))} />
        ) : (
          <Card title="أكتر شي انباع">
            <p className="mh-meta">ما انباع شي بعد</p>
          </Card>
        )}
      </div>
      <div className="reports__row">
        {lists(shown, state, nameOf).map(({ title, rows }) => (
          <Card key={title} title={title}>
            <Facts rows={rows.map((r, i) => ({ id: i, label: r.label, value: <Money>{r.value}</Money> }))} />
          </Card>
        ))}
      </div>
    </div>
  );
}
