import { useId, type CSSProperties } from 'react';
import { Money } from './Money.tsx';

export interface Kpi {
  label: string;
  value: string;
  note?: string;
}
/** At most 5, sales first. Once in a screen. `light` is the white one of the admin. */
export function KpiStrip({ items, light }: { items: readonly Kpi[]; light?: boolean }) {
  return (
    <dl className={light ? 'mh-kpis mh-kpis--light' : 'mh-kpis'}>
      {items.map((k) => (
        <div key={k.label}>
          <dt>{k.label}</dt>
          <dd>
            <Money>{k.value}</Money>
          </dd>
          {k.note && <dd className="mh-kpis__note">{k.note}</dd>}
        </div>
      ))}
    </dl>
  );
}

export interface Bar {
  label: string;
  /** Only sets the height */
  value: number;
  /** Written over the bar */
  text: string;
  /** For the table of a screen reader, when `text` is rounded */
  exact?: string;
}
export interface BarChartProps {
  title: string;
  /** At most 8, oldest first: time goes from right to left */
  bars: readonly Bar[];
  /** Heads of the table a screen reader gets */
  heads?: readonly [string, string];
}
export function BarChart({ title, bars, heads = ['الوقت', 'المبيعات'] }: BarChartProps) {
  const top = Math.max(1, ...bars.map((b) => b.value));
  const height = (b: Bar) => ({ '--h': String(Math.max(0, b.value) / top) }) as CSSProperties;
  return (
    <section className="mh-chart">
      <h2 className="mh-chart__title" aria-hidden="true">
        {title}
      </h2>
      <div className="mh-bars" aria-hidden="true">
        {bars.map((b) => (
          <div key={b.label} className="mh-bar" style={height(b)}>
            <b>
              <Money>{b.text}</Money>
            </b>
            <i />
            {b.label}
          </div>
        ))}
      </div>
      <table className="mh-hidden">
        <caption>{title}</caption>
        <thead>
          <tr>
            {heads.map((h) => (
              <th key={h} scope="col">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {bars.map((b) => (
            <tr key={b.label}>
              <th scope="row">{b.label}</th>
              <td>{b.exact ?? b.text}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}

export interface Rank {
  label: string;
  /** Sets the length of the bar, and is written when there is no `text` */
  value: number;
  text?: string;
}
/** The best few, biggest first: «أكتر شي انباع». */
export function RankList({ title, rows }: { title: string; rows: readonly Rank[] }) {
  const id = useId();
  const top = Math.max(1, ...rows.map((r) => r.value));
  const width = (r: Rank) =>
    ({ '--w': `${Math.round((Math.max(0, r.value) / top) * 100)}%` }) as CSSProperties;
  return (
    <section className="mh-chart">
      <h2 id={id} className="mh-chart__title">
        {title}
      </h2>
      <ol className="mh-ranks" aria-labelledby={id}>
        {rows.map((r) => (
          <li key={r.label}>
            <div className="mh-rank__text">
              <span>{r.label}</span>{' '}
              <b>
                <Money>{r.text ?? String(r.value)}</Money>
              </b>
            </div>
            <div className="mh-rank__bar" style={width(r)} />
          </li>
        ))}
      </ol>
    </section>
  );
}
