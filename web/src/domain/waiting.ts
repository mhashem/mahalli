import type { ShopEvent } from './events.ts';

/** What a later event can name because of this one. */
function bringsKey(e: ShopEvent): string[] {
  if (e.type === 'sold') return [`sale ${e.saleId}`];
  if (e.type === 'customerSaved') return [`customer ${e.customerId}`];
  return e.type === 'itemSaved' ? [`item ${e.item.id}`] : [];
}

const names: { [T in ShopEvent['type']]?: (e: Extract<ShopEvent, { type: T }>) => string[] } = {
  undone: (e) => [`event ${e.eventId}`],
  refunded: (e) => [`sale ${e.saleId}`],
  debtPaid: (e) => [`customer ${e.customerId}`],
  debtBefore: (e) => [`customer ${e.customerId}`],
  customerSaved: (e) => [`customer ${e.customerId}`],
  itemSaved: (e) => [`item ${e.item.id}`],
  itemRemoved: (e) => [`item ${e.itemId}`],
  stockCounted: (e) => [`item ${e.itemId}`],
  stockReceived: (e) => [`item ${e.itemId}`],
  sold: (e) => [
    ...e.lines.map((l) => `item ${l.itemId}`),
    ...(e.customerId ? [`customer ${e.customerId}`] : []),
  ],
};
const namesOf = (e: ShopEvent): string[] =>
  (names[e.type] as ((e: ShopEvent) => string[]) | undefined)?.(e) ?? [];

/**
 * Events that wait, because the server put them off, and what has to wait with them: an event that names a sale,
 * customer or item of one that waits would find nothing there. The server has the same rule in `domain::waiting`.
 */
export class Waiting {
  private readonly keys = new Set<string>();

  add(e: ShopEvent): void {
    for (const key of [`event ${e.id}`, ...bringsKey(e)]) this.keys.add(key);
  }
  /** Whether an event belongs to one that waits. */
  holds(e: ShopEvent): boolean {
    return this.keys.size > 0 && namesOf(e).some((key) => this.keys.has(key));
  }
}
