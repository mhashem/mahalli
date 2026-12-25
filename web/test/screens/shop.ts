import type { Category, ShopEvent, User } from '../../src/domain/events.ts';
import { RANA } from '../till/shop.ts';

/** The shop that the design draws, so screens can be put next to it. */
type Row = [id: string, name: string, cat: Category, price: number, cost: number, stock: number, min: number];
const ROWS: Row[] = [
  ['bread', 'خبز عربي', 'bakery', 75, 60, 46, 8],
  ['kaak', 'كعك بسمسم', 'bakery', 100, 70, 24, 5],
  ['toast', 'توست', 'bakery', 150, 112, 11, 4],
  ['milk', 'حليب 1 ليتر', 'dairy', 190, 155, 16, 6],
  ['labneh', 'لبنة 500 غ', 'dairy', 325, 260, 13, 4],
  ['eggs', 'بيض 30', 'dairy', 450, 385, 9, 3],
  ['water', 'مي 1.5 ليتر', 'drinks', 50, 32, 64, 12],
  ['juice', 'عصير برتقال', 'drinks', 125, 90, 22, 6],
  ['cola', 'كولا', 'drinks', 90, 65, 38, 10],
  ['coffee', 'قهوة 200 غ', 'drinks', 400, 310, 7, 6],
  ['rice', 'رز 1 كيلو', 'food', 210, 165, 24, 6],
  ['sugar', 'سكر 1 كيلو', 'food', 140, 115, 6, 6],
  ['oil', 'زيت 1.8 ليتر', 'food', 575, 490, 8, 3],
  ['tuna', 'تونا', 'food', 165, 120, 31, 8],
  ['soap', 'صابون جلي', 'clean', 180, 130, 14, 4],
  ['tissue', 'محارم', 'clean', 220, 160, 3, 5],
];
export const barcodeOf = (n: number): string => `528100000${String(1000 + n)}`;
const CUSTOMERS = [
  ['c1', 'أبو حسن'],
  ['c2', 'أم كريم'],
  ['c3', 'جورج'],
];

export const OWNER: User = { ...RANA, id: 'u-owner', name: 'صاحب المحل', role: 'owner' };

let n = 0;
const event = <T extends object>(body: T) =>
  ({ ...body, id: `e${++n}`, at: 1000 + n, by: OWNER.id }) as unknown as ShopEvent;

export const shopEvents = (): ShopEvent[] => [
  event({ type: 'branchOpened', name: 'ميني ماركت الضيعة', rate: 89500, openU: 10000, openL: 3000000 }),
  ...ROWS.flatMap(([id, name, cat, price, cost, stock, min], i) => [
    event({ type: 'itemSaved', item: { id, name, cat, price, cost, min, barcode: barcodeOf(i) } }),
    event({ type: 'stockCounted', itemId: id, qty: stock }),
  ]),
  ...CUSTOMERS.map(([customerId, name]) => event({ type: 'customerSaved', customerId, name })),
];
