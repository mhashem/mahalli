import { invoiceLabel } from '../../domain/invoice.ts';
import type { ShopEvent } from '../../domain/events.ts';
import { cash, lbp, usd } from '../../domain/money.ts';
import { saleLira } from '../../domain/sale.ts';

export type SoldEvent = Extract<ShopEvent, { type: 'sold' }>;
export interface ReceiptOf {
  sale: SoldEvent;
  shop: string;
  /** Whose debt it is */
  customer: string | null;
}

const two = (n: number) => String(n).padStart(2, '0');
export function clock(at: number): string {
  const d = new Date(at);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}
export function day(at: number): string {
  const d = new Date(at);
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}

/** How it was paid, as names and values under the total. */
export function payment({ sale, customer }: ReceiptOf): { label: string; value: string }[] {
  if (sale.pay === 'card') return [{ label: 'الدفع', value: 'بطاقة' }];
  if (sale.pay === 'debt') return [{ label: 'عالدفتر', value: customer ?? '' }];
  const paid = [sale.paidU ? usd(sale.paidU) : '', sale.paidL ? lbp(sale.paidL) : ''].filter(Boolean);
  return [
    { label: 'عطيتنا', value: paid.join(' و') || usd(0) },
    { label: 'رجّعنالك', value: cash({ u: sale.backU, l: sale.backL }) },
  ];
}

/** The receipt as a message, for WhatsApp and the like. */
export function receiptText(of: ReceiptOf): string {
  const { sale, shop } = of;
  return [
    shop,
    `فاتورة ${invoiceLabel(sale.no)}، ${day(sale.at)} ${clock(sale.at)}`,
    '',
    ...sale.lines.map((l) => `${l.name} × ${l.qty}: ${usd(l.qty * l.price)}`),
    ...(sale.discount ? [`حسم ${sale.discount}%`] : []),
    '',
    `المجموع: ${usd(sale.total)} (${lbp(saleLira(sale))})`,
    ...payment(of).map((p) => `${p.label}: ${p.value}`),
    '',
    'الله معك، ونطرينك',
  ].join('\n');
}

/** Through what the device shares with, or through WhatsApp where it has nothing. */
export async function shareReceipt(of: ReceiptOf): Promise<void> {
  const text = receiptText(of);
  if (navigator.share) return navigator.share({ text }).catch(() => {}); // closed without choosing
  window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener');
}
