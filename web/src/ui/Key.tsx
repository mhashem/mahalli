import { useId, type ReactNode } from 'react';
import { Money } from './Money.tsx';
import { Tap } from './Tap.tsx';

export interface KeyProps {
  /** `usd` is always green and `lira` always blue. `ink` is for things that are not money: «+12» */
  kind: 'usd' | 'lira' | 'ink';
  onClick: () => void;
  disabled?: boolean;
  children: string;
}
export function Key({ kind, onClick, disabled, children }: KeyProps) {
  return (
    <Tap className={`mh-key mh-key--${kind}`} off={disabled} onTap={onClick}>
      <Money>{children}</Money>
    </Tap>
  );
}

function Group({ ask, children }: { ask: string; children: ReactNode }) {
  const id = useId();
  return (
    <>
      <p id={id} className="mh-keys__ask">
        {ask}
      </p>
      <fieldset aria-labelledby={id} className="mh-keys__row">
        {children}
      </fieldset>
    </>
  );
}

const DOLLARS = [1, 5, 10, 20, 50];
const LIRA = [
  { amount: 100_000, label: '100 ألف' },
  { amount: 500_000, label: '500 ألف' },
  { amount: 1_000_000, label: 'مليون' },
];
export interface MoneyKeysProps {
  /** Cents to add to what was given */
  onUsd: (cents: number) => void;
  /** Whole lira to add to what was given */
  onLbp: (lira: number) => void;
  /** The customer gave exactly the amount */
  onExact: () => void;
}
/** The notes people really pay with. Each tap adds to the ones before. */
export function MoneyKeys({ onUsd, onLbp, onExact }: MoneyKeysProps) {
  return (
    <div className="mh-keys">
      <Group ask="قديش عطاك بالدولار؟">
        {DOLLARS.map((d) => (
          <Key key={d} kind="usd" onClick={() => onUsd(d * 100)}>{`$${d}`}</Key>
        ))}
        <Key kind="usd" onClick={onExact}>
          مزبوط
        </Key>
      </Group>
      <Group ask="وبالليرة؟">
        {LIRA.map((l) => (
          <Key key={l.amount} kind="lira" onClick={() => onLbp(l.amount)}>
            {l.label}
          </Key>
        ))}
      </Group>
    </div>
  );
}
