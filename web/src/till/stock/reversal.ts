import type { Item } from '../../domain/events.ts';
import type { ItemBody } from './form.ts';

const idOf = (b: ItemBody): string => (b.type === 'itemSaved' ? b.item.id : b.itemId);

/** One item back to what it was. What was sold or received since the count stays counted. */
function restore(id: string, counted: number | undefined, old?: Item, now?: Item): ItemBody[] {
  if (!old) return now ? [{ type: 'itemRemoved', itemId: id }] : [];
  const { stock, ...item } = old;
  const saved: ItemBody = { type: 'itemSaved', item };
  if (counted === undefined) return [saved];
  // only an item that is new has no count
  if (stock === null) return [{ type: 'itemRemoved', itemId: id }, saved];
  const since = (now?.stock ?? counted) - counted;
  return [saved, { type: 'stockCounted', itemId: id, qty: Math.max(0, stock + since) }];
}

/**
 * Takes back many things about goods that were written together. The log can take back only its last event, so
 * this writes what was there before instead.
 */
export function reversal(
  bodies: readonly ItemBody[],
  before: readonly Item[],
  now: readonly Item[],
): ItemBody[] {
  const counts = new Map(
    bodies.flatMap((b) => (b.type === 'stockCounted' ? [[b.itemId, b.qty] as const] : [])),
  );
  const [olds, news] = [before, now].map((items) => new Map(items.map((i) => [i.id, i])));
  return [...new Set(bodies.map(idOf))].flatMap((id) =>
    restore(id, counts.get(id), olds?.get(id), news?.get(id)),
  );
}
