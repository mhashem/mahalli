import type { Body, Category, Item, ItemInfo } from '../../domain/events.ts';
import { MAX_ID, MAX_NAME } from '../../domain/limits.ts';
import { sameCode } from '../scan/useScanner.ts';
import { typedCents, typedCode, typedCount, type Read } from '../kit/typed.ts';

/** An item as it stands in the boxes. */
export interface ItemText {
  name: string;
  price: string;
  cost: string;
  stock: string;
  min: string;
  barcode: string;
  cat: Category;
}
export type Wrong = Partial<Record<keyof ItemText, string>>;
export type ItemBody = Extract<Body, { type: 'itemSaved' | 'itemRemoved' | 'stockCounted' }>;

const NEW: ItemText = { name: '', price: '', cost: '', stock: '', min: '5', barcode: '', cat: 'other' };
const dollars = (cents: number) => (cents / 100).toFixed(2);
export const textOf = (item: Item | null): ItemText =>
  item
    ? {
        name: item.name,
        price: dollars(item.price),
        cost: dollars(item.cost),
        stock: item.stock === null ? '' : String(item.stock),
        min: String(item.min),
        barcode: item.barcode,
        cat: item.cat,
      }
    : NEW;

const READS = { price: typedCents, cost: typedCents, stock: typedCount, min: typedCount } satisfies Record<
  string,
  Read
>;
type Numbers = keyof typeof READS;
const isNumber = (box: string): box is Numbers => box in READS;

/** What is wrong with a box while someone types in it. An empty box is not wrong before they save. */
export const problemOf = (box: keyof ItemText, text: string): string | undefined =>
  isNumber(box) ? READS[box](text).problem : undefined;

export const atLoss = ({ price, cost }: ItemText): boolean =>
  (typedCents(cost).value ?? 0) > (typedCents(price).value ?? Infinity);

const long = (text: string, most: number) => Array.from(text).length > most;
function wrongName(name: string): string | undefined {
  if (!name) return 'اكتب الاسم';
  return long(name, MAX_NAME) ? 'الاسم أطول من اللازم' : undefined;
}
function wrongCode(code: string, item: Item | null, items: readonly Item[]): string | undefined {
  if (long(code, MAX_ID)) return 'الـ barcode أطول من اللازم';
  const other = items.find((i) => i.id !== item?.id && sameCode(i.barcode, code));
  return other && `هالـ barcode لـ «${other.name}»`;
}

/** A box that nobody touched holds what is true now, and is never written: see `ItemForm`. */
function checked(typed: Partial<ItemText>, item: Item | null, items: readonly Item[]): Wrong {
  const text = { ...textOf(item), ...typed };
  const all: Wrong = {
    name: wrongName(text.name.trim()),
    price: problemOf('price', text.price) ?? (typedCents(text.price).value ? undefined : 'اكتب السعر'),
    cost: problemOf('cost', text.cost),
    stock: typed.stock === undefined ? undefined : problemOf('stock', typed.stock),
    min: problemOf('min', text.min),
    barcode: wrongCode(typedCode(text.barcode), item, items),
  };
  if (typed.stock?.trim() === '' && item?.stock != null) all.stock = 'اكتب كم وحدة باقية';
  return Object.fromEntries(Object.entries(all).filter(([, problem]) => problem)) as Wrong;
}

const sameInfo = (a: ItemInfo, b: ItemInfo): boolean =>
  (['name', 'cat', 'price', 'cost', 'min', 'barcode'] as const).every((k) => a[k] === b[k]);

/** The events that make an item so. What is true already is not written. */
export function changes(old: Item | null, info: ItemInfo, qty: number | null): ItemBody[] {
  return [
    ...(old && sameInfo(old, info) ? [] : [{ type: 'itemSaved', item: info } as const]),
    ...(qty === null || qty === old?.stock ? [] : [{ type: 'stockCounted', itemId: info.id, qty } as const]),
  ];
}

const numberIn = (box: Numbers, text: ItemText): number => READS[box](text[box]).value ?? 0;
const infoOf = (id: string, text: ItemText): ItemInfo => ({
  id,
  name: text.name.trim(),
  cat: text.cat,
  price: numberIn('price', text),
  cost: numberIn('cost', text),
  min: numberIn('min', text),
  barcode: typedCode(text.barcode),
});

/** What to write for what was typed, or what is wrong and at which box. The count is written only when typed. */
export function toSave(
  typed: Partial<ItemText>,
  item: Item | null,
  items: readonly Item[],
  newId: () => string,
): { bodies: ItemBody[] } | { wrong: Wrong } {
  const wrong = checked(typed, item, items);
  if (Object.keys(wrong).length > 0) return { wrong };
  const info = infoOf(item?.id ?? newId(), { ...textOf(item), ...typed });
  return { bodies: changes(item, info, typedCount(typed.stock ?? '').value) };
}
