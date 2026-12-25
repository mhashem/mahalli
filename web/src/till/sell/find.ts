import type { Category, Item } from '../../domain/events.ts';

/** Letters that people write one for the other, so a search finds the item however it was typed. */
export const plain = (text: string): string =>
  text
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .trim();

export type Shelf = Category | 'all';
const NAMES: Record<Category, string> = {
  bakery: 'خبز',
  dairy: 'ألبان وبيض',
  drinks: 'مشروبات',
  food: 'مونة',
  clean: 'تنظيف',
  other: 'غيرو',
};
export const SHELVES = (Object.keys(NAMES) as Category[]).map((id) => ({ id, label: NAMES[id] }));
/** Only shelves with something on them. */
export function shelves(items: readonly Item[]): { id: Shelf; label: string }[] {
  const used = new Set(items.map((i) => i.cat));
  return [{ id: 'all', label: 'الكل' }, ...SHELVES.filter((s) => used.has(s.id))];
}
export function find(items: readonly Item[], shelf: Shelf, query: string): Item[] {
  const q = plain(query);
  return items.filter(
    (i) =>
      (shelf === 'all' || i.cat === shelf) &&
      (!q || plain(i.name).includes(q) || i.barcode.toLowerCase() === q),
  );
}
