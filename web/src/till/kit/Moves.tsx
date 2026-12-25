import type { Move } from '../../domain/state.ts';
import { notesText } from '../../domain/payment.ts';
import { Facts } from '../../ui/index.ts';
import { day } from '../receipt/text.ts';
import { Both } from './Both.tsx';
import { useMore } from './More.tsx';

export interface MovesProps {
  of: readonly Move[];
  /** Who handed the notes over: «دفع» for a customer, «دفعنا» for us */
  paid: string;
}
/** What made a debt bigger and smaller, the newest first. Under a payment stand the notes that were handed over. */
export function Moves({ of, paid }: MovesProps) {
  const { shown, more } = useMore(of.map((m, i) => ({ ...m, id: i })).toReversed(), 30);
  if (shown.length === 0) return <p className="mh-meta">ما في حركة بعد</p>;
  return (
    <>
      <Facts
        rows={shown.map((m) => ({
          id: m.id,
          label: `${m.text} · \u2066${day(m.at)}\u2069`,
          note: m.notes && `${paid} ${notesText(m.notes)}`,
          value: (
            <span className={m.amount < 0 ? 'moves__paid' : undefined}>
              <Both cents={m.amount} rate={m.rate} />
            </span>
          ),
        }))}
      />
      {more}
    </>
  );
}
