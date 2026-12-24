import type { Item } from '../../domain/events.ts';
import { usd } from '../../domain/money.ts';
import { isLow } from '../../domain/state.ts';
import { find } from '../sell/find.ts';

export const low = (items: readonly Item[]): Item[] => items.filter(isLow);

/** What runs low comes first: it is what one opens this screen for. */
export function stockRows(items: readonly Item[], query: string, lowOnly: boolean): Item[] {
  const found = find(items, 'all', query);
  return [...low(found), ...(lowOnly ? [] : found.filter((i) => !isLow(i)))];
}

export const leftOf = ({ stock }: Item): string => (stock === null ? 'بلا عدّ' : `\u2066${stock}\u2069`);
/** Nobody wrote what it cost: a gain as big as the price would be a lie. */
export const costOf = ({ cost }: Item): string => (cost ? usd(cost) : '—');
export const gainOf = ({ price, cost }: Item): string => (cost ? usd(price - cost) : '—');
