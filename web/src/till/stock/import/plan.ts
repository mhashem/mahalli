import type { Item, ItemInfo } from '../../../domain/events.ts';
import { MAX_CENTS, MAX_ID, MAX_NAME, MAX_QTY } from '../../../domain/limits.ts';
import type { Cents } from '../../../domain/money.ts';
import { typedCode } from '../../kit/typed.ts';
import { changes, type ItemBody } from '../form.ts';
import { plain } from '../../sell/find.ts';
import { coinOf, readNumber } from './cells.ts';
import { shelfOf, type Column, type Guess } from './columns.ts';

/** A row that can be saved. */
export interface Ready {
  /** As Excel numbers it */
  row: number;
  /** `id` is empty for a new one until it is saved */
  item: ItemInfo;
  /** Null when the sheet has no count for it */
  qty: number | null;
  kind: 'new' | 'changed' | 'same';
  /** What of the row was left out, and why */
  notes: string[];
}
export interface Unread {
  row: number;
  text: string;
  why: string;
}
export interface Plan {
  ready: Ready[];
  unread: Unread[];
}

type Cells = Partial<Record<Column, string>>;
/** A cell inside our own words keeps its own direction. */
const said = (cell: string): string => `«\u2068${cell}\u2069»`;

/** What a cell says, or a note that it was left out. An empty one says nothing. */
type Got<T> = { value?: T; note?: string };

function money(cell = '', inLira: boolean, rate: number): Cents | null {
  const coin = coinOf(cell) ?? (inLira ? 'lbp' : 'usd');
  const n = readNumber(cell, coin);
  if (n === null) return null;
  const cents = Math.round(coin === 'lbp' ? (n * 100) / rate : n * 100);
  return cents <= MAX_CENTS ? cents : null;
}
const costOf = (c: Cells, rate: number): Got<Cents> => {
  const cell = c.cost ?? c.costL;
  if (!cell) return {};
  const value = money(cell, c.cost === undefined, rate);
  return value === null ? { note: `ما فهمنا الكلفة ${said(cell)}` } : { value };
};
const countOf = (cell: string | undefined, what: string): Got<number> => {
  if (!cell) return {};
  const n = readNumber(cell, 'usd');
  const good = n !== null && Number.isInteger(n) && n <= MAX_QTY;
  return good ? { value: n } : { note: `${what} ${said(cell)} مش رقم كامل` };
};
/** What other programs write for goods without a barcode. As a code, all of them would be the same goods. */
const NO_CODE = /^(?:[^\p{L}\p{N}]|0)*$|^(?:n\/?a|none|null|لايوجد|بلا|بدون)$/iu;
/** Excel shows a long number as 5.28E+12, and copies it like that: the last digits are gone. */
const codeOf = (cell = ''): Got<string> => {
  const code = typedCode(cell).replace(/^'|\s|\.0+$/g, '');
  if (NO_CODE.test(code)) return {};
  const lost = /^\d+([.,]\d+)?e\+?\d+$/i.test(code) || code.length > MAX_ID;
  return lost
    ? { note: `الـ barcode ${said(cell)} ناقص. وسّع العمود بـ Excel وانسخه من جديد.` }
    : { value: code };
};

const TOTAL = /^(ال)?(مجموع|اجمالي)|^(grand )?total/;
/** The name and the price of a row, or why it cannot be an item. */
function core(c: Cells, rate: number): { name: string; price: Cents } | string {
  const name = (c.name ?? '').replace(/\s+/g, ' ');
  if (!name) return 'بلا اسم';
  if (TOTAL.test(plain(name))) return 'سطر المجموع';
  if (Array.from(name).length > MAX_NAME) return 'الاسم أطول من اللازم';
  const cell = c.price ?? c.priceL;
  if (!cell) return 'بلا سعر';
  const price = money(cell, c.price === undefined, rate);
  if (price === null) return `ما فهمنا السعر ${said(cell)}`;
  return price > 0 ? { name, price } : 'السعر صفر';
}

const trimmed = (code: string) => code.replace(/^0+/, '');
/** Finds goods by barcode, and by name when one of the two has no barcode. */
class Goods<T extends { name: string; barcode: string }> {
  private readonly codes = new Map<string, T>();
  private readonly names = new Map<string, T[]>();
  add(x: T): void {
    if (x.barcode) this.codes.set(trimmed(x.barcode), x);
    const name = plain(x.name);
    this.names.set(name, [...(this.names.get(name) ?? []), x]);
  }
  find({ name, barcode }: { name: string; barcode: string }): T | undefined {
    const byCode = barcode ? this.codes.get(trimmed(barcode)) : undefined;
    return byCode ?? this.names.get(plain(name))?.find((x) => !x.barcode || !barcode);
  }
}

const NEW: ItemInfo = { id: '', name: '', cat: 'other', price: 0, cost: 0, min: 5, barcode: '' };
const infoOf = ({ id, name, cat, price, cost, min, barcode }: Item): ItemInfo => ({
  id,
  name,
  cat,
  price,
  cost,
  min,
  barcode,
});

/** What a row says besides the name and the price. What it does not say, or not clearly, stays as it was. */
function extras(c: Cells, rate: number): { info: Partial<ItemInfo>; qty: number | null; notes: string[] } {
  const got = {
    cost: costOf(c, rate),
    min: countOf(c.min, 'الحد'),
    barcode: codeOf(c.barcode),
  };
  const qty = countOf(c.stock, 'الكمية');
  const cat = shelfOf(c.cat ?? '');
  const known = Object.entries(got).filter(([, x]) => x.value !== undefined);
  return {
    info: { ...Object.fromEntries(known.map(([k, x]) => [k, x.value])), ...(cat && { cat }) },
    qty: qty.value ?? null,
    notes: [...Object.values(got), qty].flatMap((x) => x.note ?? []),
  };
}

function readRow(row: number, c: Cells, shop: Goods<Item>, rate: number): Ready | string {
  const base = core(c, rate);
  if (typeof base === 'string') return base;
  const { info, qty, notes } = extras(c, rate);
  const old = shop.find({ name: base.name, barcode: info.barcode ?? '' }) ?? null;
  const item = { ...(old ? infoOf(old) : NEW), ...base, ...info };
  const kind = !old ? 'new' : changes(old, item, qty).length > 0 ? 'changed' : 'same';
  return { row, item, qty, kind, notes };
}

type Seen = Goods<{ name: string; barcode: string; row: number }>;
/**
 * The same goods twice in one sheet: the first one counts. Two barcodes under one name are two goods, and only
 * the first can be the one that the shop has under that name.
 */
function once(
  read: (shop: Goods<Item>) => Ready | string,
  shop: Goods<Item>,
  seen: Seen,
  taken: Set<string>,
) {
  const got = read(shop);
  if (typeof got === 'string') return got;
  const twin = seen.find(got.item);
  if (twin) return `مكرّر، متل السطر ${twin.row}`;
  seen.add({ ...got.item, row: got.row });
  if (!taken.has(got.item.id)) {
    if (got.item.id) taken.add(got.item.id);
    return got;
  }
  return read(new Goods<Item>());
}

/** A row that does not stand under the names of the columns, so its cells may be something else than they seem. */
function misplaced(rows: string[][], head: number, i: number): string | null {
  if (i < head) return 'فوق أسامي الأعمدة';
  const width = rows[head]?.length ?? Infinity;
  return rows[i]?.slice(width).some(Boolean) ? 'فيه خانات أكتر من أسامي الأعمدة' : null;
}

/** What would be saved from a sheet, and every row that would not, before anything is written. */
export function plan(rows: string[][], { head, columns }: Guess, items: readonly Item[], rate: number): Plan {
  const shop = new Goods<Item>();
  items.forEach((i) => shop.add(i));
  const seen: Seen = new Goods();
  const taken = new Set<string>();
  const result: Plan = { ready: [], unread: [] };
  for (const [i, cells] of rows.entries()) {
    if (i === head || cells.every((c) => !c)) continue;
    const row = i + 1;
    const named = Object.fromEntries(columns.map((c, at) => [c, cells[at] ?? ''])) as Cells;
    const got =
      misplaced(rows, head, i) ?? once((from) => readRow(row, named, from, rate), shop, seen, taken);
    if (typeof got === 'string')
      result.unread.push({
        row,
        text: cells
          .filter(Boolean)
          .map((c) => `\u2068${c}\u2069`)
          .join(' · '),
        why: got,
      });
    else result.ready.push(got);
  }
  return result;
}

/** The events of a plan. What the sheet says that is true already is not written. */
export function toBodies(ready: readonly Ready[], items: readonly Item[], newId: () => string): ItemBody[] {
  const shop = new Map(items.map((i) => [i.id, i]));
  return ready.flatMap(({ item, qty }) =>
    changes(shop.get(item.id) ?? null, { ...item, id: item.id || newId() }, qty),
  );
}
