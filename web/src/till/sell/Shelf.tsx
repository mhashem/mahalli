import { memo, startTransition, useCallback, useEffect, useMemo, useState, type KeyboardEvent } from 'react';
import { useToast } from '../../app/ToastHost.tsx';
import type { Item } from '../../domain/events.ts';
import { usd } from '../../domain/money.ts';
import { Button, Chips, Empty, Icon, Money, ProductTile, SearchField } from '../../ui/index.ts';
import { find, shelves, type Shelf as ShelfId } from './find.ts';
import { pieces } from './flow.ts';
import type { Sale } from './useSale.ts';
import { useVoice } from './useVoice.ts';

interface TileProps {
  item: Item;
  qty: number;
  onAdd: (id: string) => void;
}
/** Drawn again only when this item changes: a shop has hundreds, and a tap must show at once. */
const Tile = memo(function Tile({ item, qty, onAdd }: TileProps) {
  const left = item.stock === null ? null : item.stock - qty;
  return (
    <ProductTile
      name={item.name}
      price={usd(item.price)}
      left={left === null ? undefined : left > 0 ? `باقي ${left}` : 'خلص'}
      low={left !== null && left <= item.min}
      color={item.cat}
      qty={qty}
      onAdd={() => onAdd(item.id)}
    />
  );
});

export interface ShelfProps {
  items: readonly Item[];
  sale: Sale;
  query: string;
  onQuery: (text: string) => void;
  onScan: () => void;
  /** Adds an item to the shop, with the name that was not found */
  onNew: (name: string) => void;
}

function Tools({
  query,
  onQuery,
  onScan,
  onEnter,
}: Omit<ShelfProps, 'items' | 'sale' | 'onNew'> & { onEnter: () => void }) {
  const voice = useVoice(onQuery, useToast());
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Enter') onEnter();
  };
  return (
    <div className="shelf__tools">
      <SearchField
        label="فتّش عن غرض"
        value={query}
        onChange={onQuery}
        onKeyDown={keys}
        enterKeyHint="search"
      />
      {voice && (
        <Button
          kind={voice.listening ? 'sun' : 'ok'}
          className="shelf__mic"
          aria-label="احكي اسم الغرض"
          aria-pressed={voice.listening}
          onClick={voice.toggle}
        >
          <Icon name="mic" size={24} />
        </Button>
      )}
      <Button kind="ink" className="shelf__scan" onClick={onScan}>
        <Icon name="barcode" size={22} />
        barcode
      </Button>
    </div>
  );
}

function Nothing({ items, query, onNew }: Pick<ShelfProps, 'items' | 'query' | 'onNew'>) {
  if (items.length === 0)
    return (
      <Empty
        icon="stock"
        title="الرفوف فاضية بعد"
        hint="مرّر barcode أول غرض، أو اكتب اسمه وسعره."
        action={
          <Button kind="action" onClick={() => onNew('')}>
            غرض جديد
          </Button>
        }
      />
    );
  return (
    <Empty
      title="ما في غرض بهالاسم"
      action={<Button onClick={() => onNew(query.trim())}>زيده كغرض جديد</Button>}
    />
  );
}

/** The way to the invoice on a phone, also to the one that waits aside. */
function Bar({ sale }: { sale: Sale }) {
  const { flow, due } = sale;
  const count = pieces(flow);
  if (count === 0 && !flow.held) return null;
  return (
    <div className="shelf__bar">
      {count > 0 ? (
        <Button kind="main" wide onClick={sale.open}>
          <span>{`الفاتورة (${count})`}</span>
          <Money>{usd(due.total)}</Money>
        </Button>
      ) : (
        <Button kind="debt" wide onClick={sale.hold}>
          رجّع المعلّقة
        </Button>
      )}
    </div>
  );
}

/** More than any screen shows. */
const FIRST = 60;
/** The shelf of a big shop starts with what one sees; the rest follows without holding up a tap. */
function useFirstFew(items: readonly Item[]): readonly Item[] {
  const [all, setAll] = useState(false);
  useEffect(() => startTransition(() => setAll(true)), []);
  return all ? items : items.slice(0, FIRST);
}

export function Shelf({ items, sale, query, onQuery, onScan, onNew }: ShelfProps) {
  const [shelf, setShelf] = useState<ShelfId>('all');
  const { add, flow } = sale;
  // someone who types a name looks for it on every shelf
  const shown = useMemo(() => find(items, query ? 'all' : shelf, query), [items, shelf, query]);
  const options = useMemo(() => shelves(items), [items]);
  const drawn = useFirstFew(shown);
  const addOne = useCallback((id: string) => add(id), [add]);
  const enter = () => {
    const [only, another] = shown;
    if (!query || !only || another) return;
    add(only.id);
    onQuery('');
  };
  return (
    <section className="shelf" aria-label="البضاعة">
      <div className="shelf__top">
        <Tools query={query} onQuery={onQuery} onScan={onScan} onEnter={enter} />
        {items.length > 0 && (
          <Chips
            label="الرفوف"
            options={options}
            value={query ? 'all' : shelf}
            onChange={(id) => {
              setShelf(id);
              onQuery('');
            }}
          />
        )}
      </div>
      <div className="shelf__items">
        {shown.length > 0 ? (
          <div className="mh-tiles">
            {drawn.map((i) => (
              <Tile key={i.id} item={i} qty={flow.cart.qty[i.id] ?? 0} onAdd={addOne} />
            ))}
          </div>
        ) : (
          <Nothing items={items} query={query} onNew={onNew} />
        )}
      </div>
      <Bar sale={sale} />
    </section>
  );
}
