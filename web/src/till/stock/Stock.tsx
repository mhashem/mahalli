import { useMemo, useState } from 'react';
import { useTill } from '../../app/useTill.ts';
import type { Item } from '../../domain/events.ts';
import { Button, Empty, SearchField } from '../../ui/index.ts';
import { Panes } from '../kit/Panes.tsx';
import { sameCode, useScanner } from '../scan/useScanner.ts';
import type { ItemText } from './form.ts';
import { Import } from './import/Import.tsx';
import { ItemForm } from './ItemForm.tsx';
import { ItemList } from './ItemList.tsx';
import { low, stockRows } from './rows.ts';
import './stock.css';

/** What stands in the side: an item, a new one with what is known of it, or nothing chosen yet. */
type Side = { id: string } | { start: Partial<ItemText> } | null;

interface ToolsProps {
  query: string;
  onQuery: (text: string) => void;
  lowOnly: boolean;
  onLow: () => void;
  onNew: () => void;
  onImport: () => void;
}
function Tools({ query, onQuery, lowOnly, onLow, onNew, onImport }: ToolsProps) {
  const { items } = useTill().state;
  return (
    <div className="stock__tools">
      <SearchField label="فتّش بالبضاعة" value={query} onChange={onQuery} />
      <Button small kind="danger" className="stock__low" aria-pressed={lowOnly} onClick={onLow}>
        {`قرّب يخلص (${low(items).length})`}
      </Button>
      <Button small kind="white" onClick={onImport}>
        من Excel
      </Button>
      <Button small kind="action" onClick={onNew}>
        غرض جديد
      </Button>
    </div>
  );
}

/** Finds the scanned item, or starts a new one with that barcode. */
function useSide() {
  const { items } = useTill().state;
  const [side, setSide] = useState<Side>(null);
  const [query, setQuery] = useState('');
  useScanner((code) => {
    setQuery('');
    const item = items.find((i) => sameCode(i.barcode, code));
    setSide(item ? { id: item.id } : { start: { barcode: code } });
  });
  return { side, setSide, query, setQuery };
}

/** What the side shows. On a big screen it is never empty: the first of the list, or a new one. */
function shownIn(side: Side, items: readonly Item[], rows: readonly Item[]) {
  if (side && 'start' in side) return { item: null, start: side.start, open: true };
  const picked = items.find((i) => i.id === side?.id);
  return { item: picked ?? rows[0] ?? null, start: undefined, open: picked !== undefined };
}

function Nothing({ query }: { query: string }) {
  if (useTill().state.items.length === 0)
    return <Empty icon="stock" title="الرفوف فاضية بعد" hint="زيد أول غرض، أو جيب لايحتك من Excel." />;
  return <Empty title={query ? 'ما في غرض بهالاسم' : 'ما في شي قرّب يخلص'} />;
}

function Goods({ onImport }: { onImport: () => void }) {
  const { items } = useTill().state;
  const { side, setSide, query, setQuery } = useSide();
  const [lowOnly, setLowOnly] = useState(false);
  const rows = useMemo(() => stockRows(items, query, lowOnly), [items, query, lowOnly]);
  const { item, start, open } = shownIn(side, items, rows);
  const pick = (id: string) => setSide({ id });
  return (
    <Panes
      top={
        <Tools
          query={query}
          onQuery={setQuery}
          lowOnly={lowOnly}
          onLow={() => setLowOnly(!lowOnly)}
          onNew={() => setSide({ start: {} })}
          onImport={onImport}
        />
      }
      list={
        rows.length > 0 ? (
          <ItemList rows={rows} selected={item?.id} onPick={pick} />
        ) : (
          <Nothing query={query} />
        )
      }
      sideName={item?.name ?? 'غرض جديد'}
      onUse={() => item && pick(item.id)}
      side={
        <ItemForm
          key={item?.id ?? `new ${start?.barcode ?? ''}`}
          item={item}
          start={start}
          onSaved={pick}
          onRemoved={() => setSide(null)}
        />
      }
      open={open}
      onBack={() => setSide(null)}
    />
  );
}

export default function Stock() {
  const [importing, setImporting] = useState(false);
  return importing ? (
    <Import onClose={() => setImporting(false)} />
  ) : (
    <Goods onImport={() => setImporting(true)} />
  );
}
