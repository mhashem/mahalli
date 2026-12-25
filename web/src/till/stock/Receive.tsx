import { useState, type ReactNode } from 'react';
import type { Item } from '../../domain/events.ts';
import { Button, Key } from '../../ui/index.ts';
import { AmountSheet } from '../kit/AmountSheet.tsx';
import { typedCount } from '../kit/typed.ts';
import { useWrite } from '../kit/useWrite.ts';

const PACKS = [6, 12, 24];

/**
 * Goods arrived: a box of the usual size with one tap, or any other number. The sheet that asks for the number is
 * apart from the keys, because it holds a form and they stand inside one.
 */
export function useReceive(item: Item | null): { keys: ReactNode; sheet: ReactNode } {
  const { write } = useWrite();
  const [asking, setAsking] = useState(false);
  // an item that nobody counted yet is counted first: what is on its shelf now is not zero
  if (!item || item.stock === null) return { keys: null, sheet: null };
  const add = (qty: number) =>
    void write({ type: 'stockReceived', itemId: item.id, qty }, `انزاد ${qty} ${item.name}`);
  const close = () => setAsking(false);
  const keys = (
    <>
      <p className="side__ask">وصلت بضاعة؟</p>
      <div className="side__keys">
        {PACKS.map((n) => (
          <Key key={n} kind="ink" onClick={() => add(n)}>
            {`+${n}`}
          </Key>
        ))}
      </div>
      <Button small onClick={() => setAsking(true)}>
        رقم تاني
      </Button>
    </>
  );
  const done = (qty: number) => {
    close();
    add(qty);
  };
  const sheet = asking && (
    <AmountSheet
      title={item.name}
      label="كم وحدة وصلت؟"
      action="زيدهن"
      read={typedCount}
      onDone={done}
      onClose={close}
    />
  );
  return { keys, sheet };
}
