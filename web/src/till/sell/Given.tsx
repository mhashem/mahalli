import { useState } from 'react';
import { lbp, parseCents, parseNumber, usd } from '../../domain/money.ts';
import { Button, Chips, Money, NumberPad, Sheet } from '../../ui/index.ts';
import { SCANNED, useNoScan } from '../scan/useScanner.ts';
import type { Sale } from './useSale.ts';

type Coin = 'usd' | 'lbp';
const COINS: { id: Coin; label: string }[] = [
  { id: 'usd', label: 'دولار' },
  { id: 'lbp', label: 'ليرة' },
];

/** What the customer gave, typed: for an amount that no key has, and to put a wrong tap right. */
export function Given({ sale, onClose }: { sale: Sale; onClose: () => void }) {
  const { paid } = sale.flow;
  const [coin, setCoin] = useState<Coin>('usd');
  const [text, setText] = useState({
    usd: paid.u ? String(paid.u / 100) : '',
    lbp: paid.l ? String(paid.l) : '',
  });
  const [problem, setProblem] = useState<string>();
  useNoScan(() => () => {
    sale.give(paid);
    setText(text);
    setProblem(SCANNED);
  });
  const type = (value: string) => {
    const next = { ...text, [coin]: value };
    const wrong = sale.give({ u: parseCents(next.usd || '0') ?? 0, l: parseNumber(next.lbp || '0') ?? 0 });
    setProblem(wrong);
    if (!wrong) setText(next);
  };
  const shown = coin === 'usd' ? usd(paid.u) : lbp(paid.l);
  return (
    <Sheet title="قديش عطاك؟" onClose={onClose}>
      <Chips label="العملة" look="equal" options={COINS} value={coin} onChange={setCoin} />
      <output className="given__amount mh-amount">
        <Money>{shown}</Money>
      </output>
      <p role="alert" className="given__problem">
        {problem}
      </p>
      <NumberPad
        key={coin}
        focusHere
        label={coin === 'usd' ? 'المبلغ بالدولار' : 'المبلغ بالليرة'}
        extra={coin === 'usd' ? '.' : '000'}
        value={text[coin]}
        onChange={type}
      />
      <Button kind="main" wide onClick={onClose}>
        تمام
      </Button>
    </Sheet>
  );
}
