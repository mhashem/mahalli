import type { Options, Role } from '../../domain/events.ts';
import { cash, lbp, usd, type Cash } from '../../domain/money.ts';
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

/** What the drawer lacks of the notes that go out. Nothing of a currency that does not go out of it. */
export const shortage = (there: Cash, out: Cash): Cash => ({
  u: out.u > 0 ? Math.max(0, out.u - there.u) : 0,
  l: out.l > 0 ? Math.max(0, out.l - there.l) : 0,
});

export const both = ({ u, l }: Cash): string => `${usd(u)} و${lbp(l)}`;
/** Notes that came in or went out. A currency that did not move is not named. */
const moved = ({ u, l }: Cash): string => (l === 0 ? usd(u) : u === 0 ? lbp(l) : both({ u, l }));
/** «سحب من الصندوق» of a shift that is closed, or nothing. */
export const takenText = (s: Pick<Shift, 'takenU' | 'takenL'>): string =>
  cash({ u: s.takenU, l: s.takenL }, '');
export function drawerRows(d: Drawer): { label: string; value: string }[] {
  return [
    { label: 'فتحنا بـ', value: both({ u: d.openU, l: d.openL }) },
    { label: 'مبيعات كاش دولار', value: usd(d.salesU) },
    { label: 'مبيعات كاش ليرة', value: lbp(d.salesL) },
    { label: 'دفعات من الدفتر', value: moved({ u: d.debtsU, l: d.debtsL }) },
    { label: 'مصاريف وموردين', value: moved({ u: 0 - d.outU, l: 0 - d.outL }) },
    { label: 'سحب من الصندوق', value: moved({ u: 0 - d.takenU, l: 0 - d.takenL }) },
    { label: 'لازم يكون فيه', value: both(expected(d)) },
  ];
}
