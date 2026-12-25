import { describe, expect, it } from 'vitest';
import type { Body, Item, ShopEvent } from '../../src/domain/events.ts';
import { apply, fold, type State } from '../../src/domain/state.ts';
import { textOf, toSave, type ItemBody } from '../../src/till/stock/form.ts';
import { stockRows } from '../../src/till/stock/rows.ts';
import { reversal } from '../../src/till/stock/reversal.ts';
import { shopEvents } from './shop.ts';

const shop = fold(shopEvents());
const item = (id: string, s: State = shop): Item => s.items.find((i) => i.id === id)!;
let n = 0;
const after = (s: State, bodies: Body[]): State =>
  bodies.reduce((t, b) => apply(t, { ...b, id: `x${++n}`, at: n, by: 'u' } as ShopEvent), s);
const bread = item('bread');
const saved = (typed: Parameters<typeof toSave>[0], of: Item | null = bread) =>
  toSave(typed, of, shop.items, () => 'new');

describe('the list of goods', () => {
  it('has what runs low first, and nothing else when asked', () => {
    expect(stockRows(shop.items, '', false)).toHaveLength(16);
    expect(
      stockRows(shop.items, '', false)
        .slice(0, 2)
        .map((i) => i.id),
    ).toEqual(['sugar', 'tissue']);
    expect(stockRows(shop.items, '', true).map((i) => i.id)).toEqual(['sugar', 'tissue']);
  });
  it('finds by name and by barcode', () => {
    expect(stockRows(shop.items, 'قهوه', false).map((i) => i.id)).toEqual(['coffee']);
    expect(stockRows(shop.items, bread.barcode, false).map((i) => i.id)).toEqual(['bread']);
    const lettered = [{ ...bread, barcode: 'ABC-12' }];
    expect(stockRows(lettered, 'ABC-12', false)).toEqual(lettered);
  });
});

describe('saving an item', () => {
  it('writes nothing when nothing changed', () => expect(saved({})).toEqual({ bodies: [] }));
  it('writes the price without the count, so a sale made meanwhile stays', () => {
    const { bodies } = saved({ price: '0.80' }) as { bodies: Body[] };
    expect(bodies).toEqual([
      { type: 'itemSaved', item: expect.objectContaining({ id: 'bread', price: 80 }) },
    ]);
    expect(bodies[0]).not.toHaveProperty('item.stock');
  });
  it('writes a barcode as a scanner gives it, and finds that it is taken in any digits', () => {
    expect(saved({ barcode: ' ٥٢٨٩ ' })).toMatchObject({ bodies: [{ item: { barcode: '5289' } }] });
    const taken = item('cola').barcode.replace(/\d/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]!);
    expect(saved({ barcode: taken })).toMatchObject({ wrong: { barcode: expect.stringContaining('كولا') } });
  });
  it('writes a count alone', () =>
    expect(saved({ stock: '40' })).toEqual({ bodies: [{ type: 'stockCounted', itemId: 'bread', qty: 40 }] }));
  it('takes a new item with a name and a price; the count is not needed', () => {
    const { bodies } = saved({ name: ' شوكولا ', price: '1' }, null) as { bodies: Body[] };
    expect(bodies).toEqual([
      {
        type: 'itemSaved',
        item: { id: 'new', name: 'شوكولا', cat: 'other', price: 100, cost: 0, min: 5, barcode: '' },
      },
    ]);
  });
  it.each([
    [{ name: ' ' }, 'name'],
    [{ name: 'ا'.repeat(201) }, 'name'],
    [{ price: '' }, 'price'],
    [{ price: '0' }, 'price'],
    [{ price: '1000000.01' }, 'price'],
    [{ cost: 'x' }, 'cost'],
    [{ stock: '1000001' }, 'stock'],
    [{ stock: '' }, 'stock'],
    [{ min: '1.5' }, 'min'],
    [{ barcode: '1'.repeat(65) }, 'barcode'],
    [{ barcode: item('kaak').barcode }, 'barcode'],
  ])('refuses %o and says it at that box', (typed, box) =>
    expect(saved(typed)).toEqual({ wrong: { [box]: expect.any(String) as string } }),
  );
  it('shows a price as people write it, and an item without a count as empty', () => {
    expect(textOf(bread)).toMatchObject({ price: '0.75', cost: '0.60', stock: '46', min: '8' });
    expect(textOf({ ...bread, stock: null }).stock).toBe('');
  });
});

const same = (s: State) => s.items.map(({ id, name, price, stock }) => ({ id, name, price, stock }));
describe('taking back what was written about goods', () => {
  it('puts names, prices and counts back, and takes new items away', () => {
    const bodies: ItemBody[] = [
      { type: 'itemSaved', item: { ...bread, price: 90 } },
      { type: 'stockCounted', itemId: 'bread', qty: 5 },
      { type: 'itemSaved', item: { ...bread, id: 'fresh', barcode: '' } },
      { type: 'stockCounted', itemId: 'fresh', qty: 5 },
    ];
    const now = after(shop, bodies);
    expect(same(after(now, reversal(bodies, shop.items, now.items)))).toEqual(same(shop));
  });
  it('keeps a sale that was made meanwhile', () => {
    const bodies: ItemBody[] = [{ type: 'stockCounted', itemId: 'bread', qty: 5 }];
    const now = after(shop, [...bodies, { type: 'stockCounted', itemId: 'bread', qty: 3 }]); // two were sold
    expect(item('bread', after(now, reversal(bodies, shop.items, now.items))).stock).toBe(44);
  });
  it('makes an item that was never counted so again', () => {
    const uncounted = after(shop, [{ type: 'itemSaved', item: { ...bread, id: 'fresh' } }]);
    const bodies: ItemBody[] = [{ type: 'stockCounted', itemId: 'fresh', qty: 5 }];
    const now = after(uncounted, bodies);
    expect(item('fresh', after(now, reversal(bodies, uncounted.items, now.items))).stock).toBeNull();
  });
});
