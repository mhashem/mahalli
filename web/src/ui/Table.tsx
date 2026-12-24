import type { ReactNode } from 'react';
import { Empty } from './Card.tsx';

export interface Column<Row> {
  id: string;
  label: string;
  cell: (row: Row) => ReactNode;
  /** «34%» */
  width?: string;
}
export interface TableProps<Row> {
  /** Read by a screen reader, not shown */
  caption: string;
  /** The first one names the row */
  columns: readonly Column<Row>[];
  rows: readonly Row[];
  rowKey: (row: Row) => string;
  /** Makes the first cell a button */
  onPick?: (row: Row) => void;
  /** The key of the chosen row */
  selected?: string;
  /** Shown when there are no rows */
  empty?: string;
  /** Below this it scrolls sideways inside its card */
  minWidth?: number;
}

export function Table<Row>(props: TableProps<Row>) {
  const { caption, columns, rows, rowKey, onPick, selected, empty = 'ما في شي هون', minWidth } = props;
  if (rows.length === 0)
    return (
      <div className="mh-table">
        <Empty title={empty} />
      </div>
    );
  const [first, ...others] = columns;
  const name = (row: Row) =>
    onPick ? (
      <button
        type="button"
        className="mh-table__pick"
        aria-pressed={rowKey(row) === selected}
        onClick={() => onPick(row)}
      >
        {first?.cell(row)}
      </button>
    ) : (
      first?.cell(row)
    );
  return (
    // without buttons inside, the keyboard needs a stop here to scroll it
    <section className="mh-table" aria-label={caption} tabIndex={onPick ? undefined : 0}>
      <table style={{ minWidth }}>
        <caption className="mh-hidden">{caption}</caption>
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.id} scope="col" style={{ width: c.width }}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr key={rowKey(row)} className={rowKey(row) === selected ? 'on' : undefined}>
              <th scope="row">{name(row)}</th>
              {others.map((c) => (
                <td key={c.id}>{c.cell(row)}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </section>
  );
}
