import { describe, expect, it } from 'vitest';
import { clockAhead } from '../../src/data/clock.ts';
import type { SoldEvent } from '../../src/till/sell/flow.ts';
import { ean13, invoiceCode, invoiceOf } from '../../src/till/receipt/barcode.ts';
import { receiptText } from '../../src/till/receipt/text.ts';
import { Burst, sameCode, typedBy } from '../../src/till/scan/useScanner.ts';
import { behindMore, screensOf, SCREENS, stayOnPhone, type Screen } from '../../src/till/screens.ts';
import { find, shelves } from '../../src/till/sell/find.ts';
import { fold } from '../../src/domain/state.ts';
import { saleOf } from '../till/shop.ts';
import { shopEvents } from './shop.ts';

const key = (k: string, timeStamp: number, code = '') => ({ key: k, code, shiftKey: false, timeStamp });
const send = (burst: Burst, text: string, gap: number) =>
  Array.from(text, (k, i) => burst.key(key(k === '\n' ? 'Enter' : k, 1000 + i * gap))).at(-1);

describe('a scanner', () => {
  it('is told from a hand by its speed', () => {
    expect(send(new Burst(), '5281000001000\n', 15)).toBe('5281000001000');
    expect(send(new Burst(), '5281000001000\n', 150)).toBeNull();
    expect(send(new Burst(), '12\n', 15)).toBeNull();
  });
  it('may stumble once, and still gives the whole code', () => {
    const burst = new Burst();
    const keys = Array.from('5281000001000', (k, i) => burst.key(key(k, 1000 + i * 15 + (i > 6 ? 200 : 0))));
    expect(keys.every((k) => k === null)).toBe(true);
    expect(burst.key(key('Enter', 1000 + 13 * 15 + 200))).toBe('5281000001000');
  });
  it('is not mixed with what was typed before it', () => {
    const burst = new Burst();
    burst.key(key('9', 1000));
    expect(
      Array.from('5281\n', (k, i) => burst.key(key(k === '\n' ? 'Enter' : k, 3000 + i * 15))).at(-1),
    ).toBe('5281');
  });
  it('reads the same with an Arabic keyboard', () => {
    expect(typedBy(key('ش', 0, 'KeyA'))).toBe('a');
    expect(typedBy(key('٥', 0, 'Digit5'))).toBe('5');
    expect(typedBy(key('Shift', 0, 'ShiftLeft'))).toBe('');
  });
  it('finds goods with or without the first zero, and never those without a code', () => {
    expect(sameCode('0123456789012', '123456789012')).toBe(true);
    expect(sameCode('', '')).toBe(false);
  });
});

describe('the barcode of a receipt', () => {
  it('is drawn as the standard says', () => {
    // 4 006381 333931, the example of the standard, worked out by hand from its table
    const left = ['0001101', '0100111', '0101111', '0111101', '0001001', '0110011'];
    const right = ['1000010', '1000010', '1000010', '1110100', '1000010', '1100110'];
    expect(ean13('4006381333931')).toBe(['101', ...left, '01010', ...right, '101'].join(''));
  });
  it('holds the number of the invoice', () => {
    expect(invoiceCode(1065)).toMatch(/^29\d{11}$/);
    expect(invoiceOf(invoiceCode(1065))).toBe(1065);
    expect(invoiceOf('5281000001000')).toBeNull();
    expect(invoiceOf(invoiceCode(1065).replace(/.$/, (d) => String((Number(d) + 1) % 10)))).toBeNull();
  });
});

it('a receipt as a message says what was bought and how it was paid', () => {
  const sale: SoldEvent = { ...saleOf(2), id: 'e', at: Date.now(), by: 'u', no: 1065, pay: 'debt' };
  const text = receiptText({ sale, shop: 'محل', customer: 'أبو حسن' });
  for (const part of ['فاتورة 1065', 'خبز × 2', '$1.50', 'عالدفتر: أبو حسن']) expect(text).toContain(part);
});

describe('the shelf', () => {
  const { items } = fold(shopEvents());
  it('finds an item however its letters were typed', () => {
    expect(find(items, 'all', 'قهوه').map((i) => i.id)).toEqual(['coffee']);
    expect(find(items, 'drinks', '').length).toBe(4);
  });
  it('shows only categories that have something', () =>
    expect(shelves(items.slice(0, 4)).map((s) => s.id)).toEqual(['all', 'bakery', 'dairy']));
});

describe('the screens', () => {
  const all: Screen[] = SCREENS.map((s) => ({ ...s, show: () => null }));
  it('are shown to who may see them', () => {
    expect(screensOf('cashier', all).map((s) => s.id)).toEqual(['sell', 'invoices', 'debts', 'drawer']);
    expect(screensOf('owner', all)).toHaveLength(8);
    expect(screensOf('manager', all)).toHaveLength(8);
  });
  it('go behind «المزيد» on a phone only when there are too many', () => {
    expect(stayOnPhone(screensOf('cashier', all))).toBeUndefined();
    expect(stayOnPhone(screensOf('owner', all))).toEqual(['sell', 'stock', 'debts', 'reports']);
    expect(behindMore(screensOf('owner', all)).map((s) => s.id)).toEqual([
      'invoices',
      'drawer',
      'expenses',
      'settings',
    ]);
    expect(behindMore(screensOf('cashier', all))).toEqual([]);
  });
});

const answers = (date: string) => () => Promise.resolve(new Response(null, { headers: { Date: date } }));
it('the clock is compared with the date of the server’s answer', async () => {
  const late = await clockAhead(answers(new Date(Date.now() - 600_000).toUTCString()));
  expect(late).toBeGreaterThan(598_000);
  expect(late).toBeLessThan(602_000);
  expect(await clockAhead(() => Promise.reject(new Error('cut')))).toBeNull();
  expect(await clockAhead(() => Promise.resolve(new Response()))).toBeNull();
});
