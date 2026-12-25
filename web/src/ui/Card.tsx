import { useId, type ReactNode } from 'react';
import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';

export interface CardProps {
  title?: string;
  /** At the other end of the title: a total, a small button */
  side?: ReactNode;
  tone?: 'surface' | 'ink' | 'sun' | 'ok';
  /** No padding, for a list of `ListRow` */
  flush?: boolean;
  children: ReactNode;
}
export function Card({ title, side, tone = 'surface', flush, children }: CardProps) {
  const id = useId();
  return (
    <section
      className={`mh-card mh-card--${tone}${flush ? ' mh-card--flush' : ''}`}
      aria-labelledby={title ? id : undefined}
    >
      {title && (
        <div className="mh-card__head">
          <h2 id={id} className="mh-section">
            {title}
          </h2>
          {side}
        </div>
      )}
      {children}
    </section>
  );
}

export interface ListRowProps {
  title: string;
  meta?: ReactNode;
  value?: ReactNode;
  /** Makes the row a button */
  onPick?: () => void;
  selected?: boolean;
}
export function ListRow({ title, meta, value, onPick, selected = false }: ListRowProps) {
  const inside = (
    <>
      <span className="mh-row__text">
        {title}
        {meta && <span className="mh-meta">{meta}</span>}
      </span>
      {value && <span className="mh-row__value">{value}</span>}
    </>
  );
  if (!onPick) return <div className="mh-row">{inside}</div>;
  return (
    <button type="button" className="mh-row" aria-pressed={selected} onClick={onPick}>
      {inside}
    </button>
  );
}

export interface Fact {
  /** Needed when two rows have the same label */
  id?: string | number;
  label: string;
  /** Smaller, under the name */
  note?: ReactNode;
  value: ReactNode;
}
/** Names and values, one under the other. */
export function Facts({ rows }: { rows: readonly Fact[] }) {
  return (
    <dl className="mh-facts">
      {rows.map((r) => (
        <div key={r.id ?? r.label}>
          <dt>
            {r.label}
            {r.note && <span className="mh-meta">{r.note}</span>}
          </dt>
          <dd>{r.value}</dd>
        </div>
      ))}
    </dl>
  );
}

export interface EmptyProps {
  /** What to do first: «بلّش بأول غرض» */
  title: string;
  hint?: string;
  icon?: IconName;
  /** A `Button` */
  action?: ReactNode;
}
export function Empty({ title, hint, icon, action }: EmptyProps) {
  return (
    <div className="mh-empty">
      {icon && <Icon name={icon} size={52} />}
      <p className="mh-empty__title">{title}</p>
      {hint && <p>{hint}</p>}
      {action}
    </div>
  );
}
