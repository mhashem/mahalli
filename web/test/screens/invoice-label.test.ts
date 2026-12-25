import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { invoiceLabel, isInvoice, lastOf } from '../../src/domain/invoice.ts';
import { report, toCsv } from '../../src/domain/report.ts';
import { fold } from '../../src/domain/state.ts';
import { invoiceCode, invoiceOf } from '../../src/till/receipt/barcode.ts';
import { saleOf } from '../till/shop.ts';

const file = readFileSync(new URL('../../../fixtures/invoices.json', import.meta.url), 'utf8');
const cases = JSON.parse(file) as { no: number; label: string }[];

it.each(cases)(
  '$no is called the same as on the server, and fits in the code of a receipt',
  ({ no, label }) => {
    expect(invoiceLabel(no)).toBe(label);
    expect(invoiceOf(invoiceCode(no))).toBe(no);
  },
);

it('is found with the till or without it', () => {
  expect(['2-1003', '2-1', '1003', '100'].map((t) => isInvoice(2_001_003, t))).toEqual([
    true,
    true,
    true,
    true,
  ]);
  expect(['1-1003', '2001003', '3'].map((t) => isInvoice(2_001_003, t))).toEqual([false, false, false]);
});

it('is found by the number pasted from a receipt, with its marks', () => {
  expect(isInvoice(2_001_003, invoiceLabel(2_001_003))).toBe(true);
  expect(isInvoice(1_001_003, invoiceLabel(2_001_003))).toBe(false);
});

it('the last of a till looks only at its own', () => {
  expect(lastOf(2, [])).toBe(2_001_000);
  expect(lastOf(2, [1005, 1_009_999, 2_001_004, 2_001_003, 3_001_001])).toBe(2_001_004);
});

it('the file and the movements say the same number', () => {
  const debt = { ...saleOf(), no: 2_001_003, pay: 'debt', customerId: 'c1', paidU: 0 } as const;
  const state = fold([
    { type: 'customerSaved', customerId: 'c1', name: 'جورج', id: 'c', at: 1, by: 'u' },
    { ...debt, id: 's', at: 2, by: 'u' },
  ]);
  expect(state.customers[0]?.moves[0]?.text).toBe(`فاتورة ${invoiceLabel(2_001_003)}`);
  expect(toCsv(state, report(state, 'day', 2))).toContain(`\r\n${invoiceLabel(2_001_003)},`);
});
