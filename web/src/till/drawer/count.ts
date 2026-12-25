import type { Options, Role } from '../../domain/events.ts';
import { lbp, usd, type Cash } from '../../domain/money.ts';
import { expected, type Drawer, type Shift } from '../../domain/state.ts';

/** A cashier who counts blind sees nothing that tells what must be there, before the count and after it. */
export const seesNumbers = (role: Role, options: Options): boolean =>
  role !== 'cashier' || !options.blindCount;

/** What was found, less what must be there. */
export const gap = (s: Pick<Shift, 'countedU' | 'countedL' | 'expectedU' | 'expectedL'>): Cash => ({
  u: s.countedU - s.expectedU,
  l: s.countedL - s.expectedL,
});
const say = (n: number, show: (n: number) => string): string[] =>
  n === 0 ? [] : [`${n < 0 ? 'ناقص' : 'زايد'} ${show(Math.abs(n))}`];
/** «ناقص $5.00، زايد 3,000 ل.ل», or nothing when the drawer is right. */
export const gapText = ({ u, l }: Cash): string => [...say(u, usd), ...say(l, lbp)].join('، ');

const both = ({ u, l }: Cash): string => `${usd(u)} و${lbp(l)}`;
export function drawerRows(d: Drawer): { label: string; value: string }[] {
  return [
    { label: 'فتحنا بـ', value: both({ u: d.openU, l: d.openL }) },
    { label: 'مبيعات كاش دولار', value: usd(d.salesU) },
    { label: 'مبيعات كاش ليرة', value: lbp(d.salesL) },
    { label: 'دفعات من الدفتر', value: usd(d.debts) },
    { label: 'مصاريف وموردين', value: usd(-d.out) },
    { label: 'لازم يكون فيه', value: both(expected(d)) },
  ];
}
