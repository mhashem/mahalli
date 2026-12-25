import type { Category } from '../../../domain/events.ts';
import { plain, SHELVES } from '../../sell/find.ts';
import { coinOf, readNumber } from './cells.ts';

/** What a column holds. `priceL` and `costL` are the same in lira. */
export type Column =
  'name' | 'price' | 'priceL' | 'cost' | 'costL' | 'stock' | 'min' | 'barcode' | 'cat' | 'skip';
/** What was understood of a sheet. */
export interface Guess {
  /** The row with the names of the columns, or -1 */
  head: number;
  columns: Column[];
}

/**
 * Words that name a column, the surest first. They are asked in this order, because "سعر الشراء" has the word of
 * a price in it, and "min stock" the word of a count.
 */
const WORDS: [Column, string[]][] = [
  ['barcode', ['barcode', 'bar code', 'باركود', 'بار كود', 'ean', 'upc', 'code', 'كود']],
  ['min', ['حد ادني', 'الحد الادني', 'min', 'reorder', 'نبه', 'اقل كميه']],
  ['cat', ['فئه', 'قسم', 'category', 'department', 'مجموعه', 'group', 'نوع', 'type', 'الرف']],
  ['cost', ['كلفه', 'cost', 'شراء', 'purchase', 'buy', 'راسمال', 'راس المال', 'جمله', 'wholesale']],
  ['price', ['بيع', 'مبيع', 'sell', 'sale', 'retail', 'مفرق', 'سعر', 'price', 'ثمن']],
  ['stock', ['كميه', 'qty', 'quantity', 'stock', 'مخزون', 'باقي', 'رصيد', 'جرد', 'عدد', 'count', 'on hand']],
  [
    'name',
    ['اسم', 'name', 'صنف', 'غرض', 'منتج', 'ماده', 'بضاعه', 'سلعه', 'item', 'product', 'description', 'بيان'],
  ],
];
/** The number of a line and the sums are of no use, whatever other word stands with them. */
const USELESS = /(?:^|\s)(?:رقم|no|id|total|amount)(?:\s|\.|$)|اجمالي|مجموع(?!ه)|صرف|#/;

const headText = (cell: string): string =>
  plain(cell)
    .replace(/[\s_/:()-]+/g, ' ')
    .trim();
/** A Latin word from its start, so that "description" has no "sc…" in it; Arabic ones have "ال" and more before. */
const says = (head: string, word: string): boolean =>
  /^[a-z]/.test(word) ? new RegExp(`(?:^|[^a-z])${word}`).test(head) : head.includes(word);

const isLira = (head: string) => coinOf(head) === 'lbp';
/** The best column for a field: by the surest word, and in dollars when there are two. */
function best(heads: string[], taken: Set<number>, words: string[]): number {
  for (const word of words) {
    const found = heads.flatMap((h, i) => (!taken.has(i) && !USELESS.test(h) && says(h, word) ? [i] : []));
    const inDollars = found.find((i) => !isLira(heads[i] ?? ''));
    if (found.length > 0) return inDollars ?? found[0] ?? -1;
  }
  return -1;
}

const most = (cells: string[], is: (c: string) => boolean): boolean => {
  const full = cells.filter(Boolean);
  return full.length > 0 && full.filter(is).length * 2 > full.length;
};

const LIRA: Partial<Record<Column, Column>> = { price: 'priceL', cost: 'costL' };
const BIG = 1000; // nothing on a shelf costs $1,000, and everything costs more than 1,000 lira

/** The money of a column: what its name says, or else how big its numbers are. */
function withCoin(column: Column, head: string, cells: string[]): Column {
  const lira = LIRA[column];
  if (!lira) return column;
  const said = coinOf(head);
  if (said) return said === 'lbp' ? lira : column;
  const unmarked = cells.filter((c) => !coinOf(c));
  return most(unmarked, (c) => (readNumber(c, 'lbp') ?? 0) >= BIG) ? lira : column;
}

const columnOf = (rows: string[][], i: number): string[] => rows.map((r) => r[i] ?? '');

function byNames(heads: string[]): Column[] {
  const columns: Column[] = heads.map(() => 'skip');
  const taken = new Set<number>();
  for (const [column, words] of WORDS) {
    const at = best(heads, taken, words);
    if (at < 0) continue;
    columns[at] = column;
    taken.add(at);
  }
  return columns;
}

/** 1, 2, 3 or 101, 102, 103 at the start of the rows: a number of the line or of the item, not a price. */
const isNumbering = (cells: string[]): boolean =>
  cells.length > 2 && new Set(cells).size === cells.length && cells.every((c) => /^\d{1,5}$/.test(plain(c)));

/** Without names: letters are the name, long numbers the barcode, and then the price before the count. */
function byContent(rows: string[][], width: number): Column[] {
  const left = new Set<Column>(['barcode', 'name', 'price', 'stock', 'cost']);
  const take = (...wanted: Column[]): Column => {
    const column = wanted.find((c) => left.has(c)) ?? 'skip';
    left.delete(column);
    return column;
  };
  return Array.from({ length: width }, (_, i) => {
    const cells = columnOf(rows, i);
    if (i === 0 && width > 2 && isNumbering(cells)) return 'skip';
    if (most(cells, (c) => /^\d{8,14}$/.test(plain(c)))) return take('barcode');
    if (!most(cells, (c) => readNumber(c, coinOf(c) ?? 'usd') !== null)) return take('name');
    const whole = most(cells, (c) => /^\d{1,4}$/.test(plain(c)));
    return whole && !left.has('price') ? take('stock', 'cost') : take('price', 'cost', 'stock');
  });
}

/** The names of the columns are near the top, maybe under a title. */
function headOf(rows: string[][]): { head: number; columns: Column[] } | null {
  for (const [head, row] of rows.slice(0, 15).entries()) {
    const columns = byNames(row.map(headText));
    if (columns.filter((c) => c !== 'skip').length >= 2) return { head, columns };
  }
  return null;
}

/** What each column is. Only a guess: the person sees it and can change it. */
export function guess(rows: string[][]): Guess {
  const width = Math.max(0, ...rows.slice(0, 200).map((r) => r.length));
  const named = headOf(rows);
  const head = named?.head ?? -1;
  const body = rows.slice(head + 1);
  const found = named?.columns ?? byContent(body.slice(0, 50), width);
  const columns = Array.from({ length: width }, (_, i) =>
    withCoin(found[i] ?? 'skip', headText(rows[head]?.[i] ?? ''), columnOf(body.slice(0, 200), i)),
  );
  return { head, columns };
}

const SLOT = (c: Column): Column => (c === 'priceL' ? 'price' : c === 'costL' ? 'cost' : c);
/** One column changed by the person. The one that had this place before gives it up. */
export const assign = (columns: readonly Column[], at: number, to: Column): Column[] =>
  columns.map((c, i) => (i === at ? to : to !== 'skip' && SLOT(c) === SLOT(to) ? 'skip' : c));

const MORE: Record<Exclude<Category, 'other'>, string[]> = {
  bakery: ['خبز', 'فرن', 'مخبوز', 'bakery', 'bread'],
  dairy: ['لبن', 'البان', 'اجبان', 'بيض', 'dairy', 'cheese'],
  drinks: ['مشروب', 'عصير', 'drink', 'beverage', 'juice'],
  food: ['مونه', 'غذا', 'معلب', 'food', 'grocery', 'حبوب'],
  clean: ['تنظيف', 'منظف', 'clean', 'detergent'],
};
/** The shelf that a category of another program means, or null when it is not one of ours. */
export function shelfOf(cell: string): Category | null {
  const text = plain(cell);
  const exact = SHELVES.find((s) => plain(s.label) === text)?.id;
  const near = SHELVES.find(({ id }) => id !== 'other' && MORE[id].some((w) => text.includes(w)))?.id;
  return exact ?? near ?? null;
}
