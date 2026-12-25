import { describe, expect, it } from 'vitest';
import { fold } from '../../src/domain/state.ts';
import { guess, type Column } from '../../src/till/stock/import/columns.ts';
import { decode } from '../../src/till/stock/import/decode.ts';
import { readTable } from '../../src/till/stock/import/paste.ts';
import { plan, toBodies, type Plan } from '../../src/till/stock/import/plan.ts';
import { understand } from '../../src/till/stock/import/sheet.ts';
import { refusal } from '../../src/domain/limits.ts';
import { barcodeOf, shopEvents } from './shop.ts';

const shop = fold(shopEvents());
/** What the screen shows for a pasted text, when nobody changes a column. */
function understood(text: string, columns?: Column[]): Plan {
  const { rows, guess: g } = understand(text);
  return plan(rows, columns ? { ...g, columns } : g, shop.items, 89_500);
}
const first = (text: string) => {
  const { ready } = understood(text);
  return { ...ready[0]?.item, qty: ready[0]?.qty, notes: ready[0]?.notes };
};

describe('reading the cells', () => {
  it.each([
    ['tabs', 'اسم\tسعر\nخبز\t1,5'],
    ['semicolons', 'اسم;سعر\nخبز;1,5'],
    ['Arabic semicolons', 'اسم؛سعر\nخبز؛1,5'],
    ['commas', 'اسم,سعر\r\nخبز,"1,5"\r\n'],
    ['old Macs', 'اسم,سعر\rخبز,"1,5"'],
    ['the mark of Excel', '\ufeffsep=;\nخبز;1,5\nاسم;سعر'],
  ])('with %s', (_name, text) => expect(readTable(text)).toContainEqual(['خبز', '1,5']));
  it('keeps the number of each row as Excel shows it, with the empty ones', () =>
    expect(readTable('اسم\tسعر\n\nخبز\t1\n')).toEqual([['اسم', 'سعر'], [''], ['خبز', '1']]));
  it('reads quotes, also a new line inside them, and one that is only an inch', () => {
    expect(readTable('"خبز\nكبير"\t1\n"قال ""مرحبا"""\t2')).toEqual([
      ['خبز\nكبير', '1'],
      ['قال "مرحبا"', '2'],
    ]);
    expect(readTable('شاشة 24"\t1\n"لبنة" بلدية\t2\n"زعتر\t3')).toEqual([
      ['شاشة 24"', '1'],
      ['"لبنة" بلدية', '2'],
      ['"زعتر', '3'],
    ]);
  });
});

const columns = (header: string, row = 'خبز\t1\t1\t1\t1') => guess(readTable(`${header}\n${row}`)).columns;
describe('finding the columns', () => {
  it.each<[string, Column[]]>([
    ['اسم الصنف\tسعر المبيع\tسعر الشراء\tالكمية\tالباركود', ['name', 'price', 'cost', 'stock', 'barcode']],
    ['Barcode\tItem Name\tCost\tSelling Price\tQty', ['barcode', 'name', 'cost', 'price', 'stock']],
    ['رقم الصنف\tالصنف\tالسعر\tالحد الأدنى\tالفئة', ['skip', 'name', 'price', 'min', 'cat']],
    ['ITEM\tCATEGORY\tPRICE LBP\tPRICE USD\tTOTAL', ['name', 'cat', 'skip', 'price', 'skip']],
    ['المنتج\tالكلفة ل.ل\tالسعر بالليرة\tالمخزون\tملاحظات', ['name', 'costL', 'priceL', 'stock', 'skip']],
    ['المادة\tسعر الصرف\tسعر $\tسعر ل.ل\tQTY', ['name', 'skip', 'price', 'skip', 'stock']],
    ['الْبِضَاعَة\tسعر الجملة\tسعر المفرق\tعدد\tكود', ['name', 'cost', 'price', 'stock', 'barcode']],
  ])('%s', (header, want) => expect(columns(header)).toEqual(want));
  it('takes big numbers for lira when nobody says which money it is', () => {
    expect(columns('الاسم\tالسعر', 'خبز\t67500')).toEqual(['name', 'priceL']);
    expect(columns('الاسم\tالسعر', 'خبز\t$1,500')).toEqual(['name', 'price']);
  });
  it('passes over a title above the names of the columns', () => {
    const table = readTable('لائحة الأسعار\t\n\t\nالاسم\tالسعر\nخبز\t1');
    expect(guess(table)).toMatchObject({ head: 2, columns: ['name', 'price'] });
  });
  it('does not take the number of a line for its price', () =>
    expect(guess(readTable('101\tبيبسي\t0.5\n102\tميرندا\t0.5\n103\tسفن\t0.75')).columns).toEqual([
      'skip',
      'name',
      'price',
    ]));
  it('works without names, by what is in the columns', () =>
    expect(guess(readTable('5281000001000\tخبز\t0.75\t46\n5281000001001\tكعك\t1\t20'))).toMatchObject({
      head: -1,
      columns: ['barcode', 'name', 'price', 'stock'],
    }));
});

describe('a price with a comma in a list with commas', () => {
  it('is put together again when there is one way to do it', () => {
    const { ready } = understood('الاسم,السعر,الكمية\nشوكولا,89,500,10\nعلكة,1,790,000,5\nمصاصة,179000,7');
    expect(ready.map((r) => [r.item.price, r.qty])).toEqual([
      [100, 10],
      [2000, 5],
      [200, 7],
    ]);
  });
  it('is never taken for a smaller one: with two ways the row cannot be read', () => {
    const { ready, unread } = understood('الاسم,السعر,الكمية\nشوكولا,89,500,100\nعلكة,89500,3');
    expect(ready.map((r) => r.item.name)).toEqual(['علكة']);
    expect(unread).toMatchObject([{ row: 2, why: 'فيه خانات أكتر من أسامي الأعمدة' }]);
  });
});

describe('reading an item', () => {
  it.each([
    ['1.5', 150],
    ['$1.50', 150],
    ['1.5 $', 150],
    ['USD 1.50', 150],
    ['١٫٥', 150],
    ['1,5', 150],
    ['$1,250.00', 125_000],
    ['67 125 ل.ل', 75],
    ['67,125 ل.ل', 75],
    ['67.125 ل.ل.', 75],
    ['L.L. 67,125', 75],
    ['٦٧١٢٥ ليرة', 75],
    ['LBP 67125', 75],
    ['67,125 ليرة لبنانية', 75],
    ['USD $1.50', 150],
    ['$.50', 50],
  ])('the price %s', (price, cents) => expect(first(`الاسم\tالسعر\nشوكولا\t${price}`).price).toBe(cents));
  it('in lira by the name of the column', () =>
    expect(first('الاسم\tالسعر بالليرة\nشوكولا\t89.500').price).toBe(100));
  it('takes the item without what it cannot read beside the price, and says so', () => {
    const got = first('الاسم,السعر,الكلفة,الكمية,barcode\nشوكولا,1,؟,2.5,5.28E+12');
    expect(got).toMatchObject({ price: 100, cost: 0, qty: null, barcode: '' });
    expect(got.notes).toHaveLength(3);
  });
  it('knows the shelf from its name', () => {
    expect(first('الاسم\tالسعر\tالفئة\nبيبسي\t1\tالمشروبات').cat).toBe('drinks');
    expect(first('الاسم\tالسعر\tالفئة\nبيبسي\t1\tشي تاني').cat).toBe('other');
    expect(first('الاسم\tالسعر\tالفئة\nكولا\t1\tشي تاني').cat).toBe('drinks'); // as it was
  });
});

describe('the rows it could not read', () => {
  it('are named with their number, what they hold and why', () => {
    const { ready, unread } = understood(
      [
        'الاسم\tالسعر\tbarcode',
        'شوكولا\t1\t111',
        '',
        'مشروبات\t\t',
        '\t2\t',
        'علكة\tبكرا\t',
        'علكة\t0\t',
        'علكة\t-1\t',
        'علكة\t9999999\t',
        'علكة\t$1 $200\t',
        'شوكولا\t2\t',
        'مصاصة\t1\t0111',
        'المجموع\t25\t',
      ].join('\n'),
    );
    expect(ready.map((r) => [r.row, r.item.name])).toEqual([[2, 'شوكولا']]);
    expect(unread.map((u) => u.row)).toEqual([4, 5, 6, 7, 8, 9, 10, 11, 12, 13]);
    expect(unread[0]).toEqual({ row: 4, text: '\u2068مشروبات\u2069', why: 'بلا سعر' });
    expect(unread.at(-2)).toMatchObject({ why: 'مكرّر، متل السطر 2' });
  });
  it('are all of them when there is no name or no price', () => {
    expect(understood('شي\nتاني').ready).toEqual([]);
    expect(understood('').unread).toEqual([]);
  });
});

describe('goods that are in the shop already', () => {
  it('are changed, by barcode first and by name after; what the sheet does not say stays', () => {
    const { ready } = understood(`barcode\tالاسم\tالسعر\n${barcodeOf(0)}\tخبز كبير\t0.80\n\tكولا\t0.95`);
    expect(ready.map((r) => [r.kind, r.item.id, r.item.price, r.item.cost])).toEqual([
      ['changed', 'bread', 80, 60],
      ['changed', 'cola', 95, 65],
    ]);
  });
  it('are left alone when the sheet says nothing new', () => {
    const { ready } = understood('الاسم\tالسعر\tالكمية\nكولا\t0.90\t38');
    expect(ready[0]?.kind).toBe('same');
    expect(toBodies(ready, shop.items, () => 'x')).toEqual([]);
  });
  it('are not mixed with another barcode of the same name', () =>
    expect(understood('barcode\tالاسم\tالسعر\n99887766\tكولا\t2').ready[0]?.kind).toBe('new'));
});

it('writes only what the server takes, and a count only where there is one', () => {
  const { ready } = understood('الاسم\tالسعر\tالكمية\nشوكولا\t1\t12\nعلكة\t0.25\t\nكولا\t0.90\t30');
  let n = 0;
  const bodies = toBodies(ready, shop.items, () => `new-${++n}`);
  expect(bodies.map((b) => b.type)).toEqual(['itemSaved', 'stockCounted', 'itemSaved', 'stockCounted']);
  expect(bodies.map(refusal)).toEqual([null, null, null, null]);
  expect(bodies.at(-1)).toEqual({ type: 'stockCounted', itemId: 'cola', qty: 30 });
});

it('reads 5,000 rows in no time a person would notice', () => {
  const rows = Array.from({ length: 5000 }, (_, i) => `غرض ${i}\t${(i % 90) + 1}.25\t${i % 40}`);
  const from = performance.now();
  expect(understood(['الاسم\tالسعر\tالكمية', ...rows].join('\n')).ready).toHaveLength(5000);
  expect(performance.now() - from).toBeLessThan(1500);
});

const bytes = (...n: number[]) => new Uint8Array(n);
describe('a file', () => {
  it('may be in UTF-8, in the Arabic of old Windows, or what Excel calls Unicode text', () => {
    expect(decode(new TextEncoder().encode('\ufeffخبز'))).toBe('خبز');
    expect(decode(bytes(0xce, 0xc8, 0xd2))).toBe('خبز');
    expect(decode(bytes(0xff, 0xfe, 0x2e, 0x06, 0x28, 0x06, 0x32, 0x06))).toBe('خبز');
  });
  it('of Excel itself is not text', () => {
    expect(decode(bytes(0x50, 0x4b, 0x03, 0x04, 0))).toBeNull();
    expect(decode(bytes(0xd0, 0xcf, 0x11, 0xe0, 0))).toBeNull();
  });
});

const codeOf = (code: string) => first(`barcode\tالاسم\tالسعر\n${code}\tشوكولا\t1`).barcode;
describe('sheets out of other programs', () => {
  it('do not lose goods without a barcode, whatever stands in its place', () => {
    const marks = ['0', '0', '-', '-', 'N/A', 'n/a', 'لا يوجد', 'لا يوجد', '000', 'بلا'];
    const { ready, unread } = understood(
      ['barcode\tالاسم\tالسعر', ...marks.map((m, i) => `${m}\tغرض ${i}\t1`)].join('\n'),
    );
    expect(unread).toEqual([]);
    expect(ready.map((r) => r.item.barcode)).toEqual(marks.map(() => ''));
  });
  it('give the barcode as a scanner reads it: no hidden marks, Latin digits, its own letters', () => {
    expect(codeOf('\u202a5281000009999\u202c')).toBe('5281000009999');
    expect(codeOf('٥٢٨١٠٠٠٠٠٩٩٩٩')).toBe('5281000009999');
    expect(codeOf('ABC-12')).toBe('ABC-12');
  });
  it('find the goods of the shop also when the name has hidden marks', () =>
    expect(first('الاسم\tالسعر\n\u200fكولا\u200f\t2').id).toBe('cola'));
  it.each([
    ['0,500', 50],
    ['1.250,50', 125_050],
    ['1,250.50', 125_050],
    ['2,5', 250],
  ])('mean %s as people there write it', (price, cents) =>
    expect(first(`الاسم\tالسعر بالدولار\nشوكولا\t${price}`).price).toBe(cents),
  );
  it('are asked again about a number that can be more than one', () =>
    expect(understood('الاسم\tالسعر بالدولار\nشوكولا\t12,34,56').unread).toHaveLength(1));
  it('never write two goods over one of the shop', () => {
    const [cola] = shop.items.filter((i) => i.id === 'cola').map((i) => ({ ...i, barcode: '' }));
    const { rows, guess: g } = understand('الاسم\tالسعر\tbarcode\nكولا\t1\t111111\nكولا\t2\t222222');
    const { ready } = plan(rows, g, [cola!], 89_500);
    expect(ready.map((r) => [r.kind, r.item.barcode, r.item.price])).toEqual([
      ['changed', '111111', 100],
      ['new', '222222', 200],
    ]);
    const saved = toBodies(ready, [cola!], () => 'new').map((b) => b.type === 'itemSaved' && b.item.id);
    expect(saved).toEqual(['cola', 'new']);
  });
});
