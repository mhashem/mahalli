import { isInvoice } from '../../domain/invoice.ts';
import { cash, lbp, usd } from '../../domain/money.ts';
import { PAY_NAMES } from '../../domain/report.ts';
import type { Sale } from '../../domain/state.ts';
import { clock, day } from '../receipt/text.ts';
import { plain } from '../sell/find.ts';

/** Newest first. A number finds the invoices that begin with it, with or without the till's, in any digits. */
export function invoices(sales: readonly Sale[], query: string): Sale[] {
  const no = plain(query);
  return sales.filter((s) => !no || isInvoice(s.no, no)).toReversed();
}

/** When, how it was paid and by whom it was sold. The day only when it is not today. */
export function metaOf(sale: Sale, seller: string, now: number): string {
  const when = day(sale.at) === day(now) ? clock(sale.at) : `${day(sale.at)} ${clock(sale.at)}`;
  return [`\u2066${when}\u2069`, PAY_NAMES[sale.pay], seller, ...(sale.refunded ? ['مرتجعة'] : [])].join(
    ' · ',
  );
}

/** Someone who had paid the debt already keeps the money as credit: no event gives cash back for it. */
function offDebt(customer: string, balance: number): string {
  const off = `نزلت عن دفتر ${customer}`;
  return balance < 0 ? `${off}. صار إلو ${usd(-balance)} عنّا، منحسمها من المرة الجاي.` : off;
}

/** What to do with the money of a refund. It is what the sale put in the drawer, so the count stays right. */
export function giveBack(sale: Sale, customer: string, balance: number): string {
  if (sale.pay === 'debt') return offDebt(customer, balance);
  if (sale.pay === 'card') return `رجّعلو ${usd(sale.total)} عالبطاقة`;
  const u = sale.paidU - sale.backU;
  const l = sale.paidL - sale.backL;
  const give = cash({ u: Math.max(0, u), l: Math.max(0, l) });
  if (u < 0) return `رجّعلو ${give}، وخود منو ${usd(-u)}`;
  return l < 0 ? `رجّعلو ${give}، وخود منو ${lbp(-l)}` : `رجّعلو ${give}`;
}
