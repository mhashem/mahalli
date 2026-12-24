import { Money } from './Money.tsx';

export type TileColor = 'bakery' | 'dairy' | 'drinks' | 'food' | 'clean' | 'other';

export interface ProductTileProps {
  name: string;
  price: string;
  /** «باقي 44» or «خلص». Leave out for an item that was never counted. */
  left?: string;
  low?: boolean;
  color: TileColor;
  /** How many are in the invoice */
  qty: number;
  onAdd: () => void;
}
/** Goes in a `<div className="mh-tiles">`, the grid of the design. */
export function ProductTile({ name, price, left, low, color, qty, onAdd }: ProductTileProps) {
  return (
    <button type="button" className={`mh-tile mh-tile--${color}`} onClick={onAdd}>
      <span className="mh-tile__name">{name}</span>{' '}
      <span className="mh-tile__foot">
        <span className="mh-tile__price">
          <Money>{price}</Money>
        </span>{' '}
        {left && <span className={`mh-tile__left${low ? ' mh-tile__left--low' : ''}`}>{left}</span>}
      </span>
      {qty > 0 && (
        <span className="mh-tile__qty">
          {' '}
          {qty} <span className="mh-hidden">بالفاتورة</span>
        </span>
      )}
    </button>
  );
}

export interface CartLineProps {
  name: string;
  /** The total of the line */
  sum: string;
  qty: number;
  onMore: () => void;
  /** On one, this takes the item off. There is no other delete and no question. */
  onLess: () => void;
}
export function CartLine({ name, sum, qty, onMore, onLess }: CartLineProps) {
  return (
    <div className="mh-line">
      <div className="mh-line__text">
        {name}
        <span className="mh-meta">
          <Money>{sum}</Money>
        </span>
      </div>
      <button type="button" className="mh-step" aria-label={`نقّص ${name}`} onClick={onLess}>
        −
      </button>
      <span className="mh-line__qty">{qty}</span>
      <button type="button" className="mh-step" aria-label={`زيد ${name}`} onClick={onMore}>
        +
      </button>
    </div>
  );
}
