import { useWide } from '../../app/useWide.ts';
import type { Item } from '../../domain/events.ts';
import { usd } from '../../domain/money.ts';
import { isLow } from '../../domain/state.ts';
import { ListRow, Money, Table, type Column } from '../../ui/index.ts';
import { useMore } from '../kit/More.tsx';
import { costOf, gainOf, leftOf } from './rows.ts';

const Left = ({ item, before = '' }: { item: Item; before?: string }) => (
  <b
    className={isLow(item) ? 'mh-danger' : undefined}
  >{`${item.stock === null ? '' : before}${leftOf(item)}`}</b>
);
const COLUMNS: Column<Item>[] = [
  { id: 'name', label: 'الغرض', width: '34%', cell: (i) => i.name },
  { id: 'cost', label: 'الكلفة', width: '16%', cell: (i) => <Money>{costOf(i)}</Money> },
  {
    id: 'price',
    label: 'السعر',
    width: '16%',
    cell: (i) => (
      <span className="stock__price">
        <Money>{usd(i.price)}</Money>
      </span>
    ),
  },
  { id: 'gain', label: 'الربح', width: '16%', cell: (i) => <Money>{gainOf(i)}</Money> },
  { id: 'left', label: 'الباقي', width: '18%', cell: (i) => <Left item={i} /> },
];

export interface ItemListProps {
  rows: readonly Item[];
  selected?: string;
  onPick: (id: string) => void;
}
/** A table where there is room for one, and a list on a phone. */
export function ItemList({ rows, selected, onPick }: ItemListProps) {
  const wide = useWide();
  const { shown, more } = useMore(rows);
  return (
    <>
      {wide ? (
        <Table
          caption="البضاعة"
          columns={COLUMNS}
          rows={shown}
          rowKey={(i) => i.id}
          selected={selected}
          minWidth={440}
          onPick={(i) => onPick(i.id)}
        />
      ) : (
        shown.map((i) => (
          <ListRow
            key={i.id}
            title={i.name}
            meta={<Money>{usd(i.price)}</Money>}
            value={<Left item={i} before="باقي " />}
            onPick={() => onPick(i.id)}
          />
        ))
      )}
      {more}
    </>
  );
}
