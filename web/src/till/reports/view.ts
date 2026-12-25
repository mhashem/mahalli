import { cash, usd } from '../../domain/money.ts';
import type { Period, Report } from '../../domain/report.ts';
import type { State } from '../../domain/state.ts';
import { outside } from '../debts/debts.ts';
import { low } from '../stock/rows.ts';

export const PERIODS: { id: Period; label: string }[] = [
  { id: 'day', label: 'اليوم' },
  { id: 'week', label: '7 أيام' },
  { id: 'month', label: 'الشهر' },
];
export const CHART: Record<Period, string> = {
  day: 'المبيعات حسب الساعة',
  week: 'المبيعات حسب اليوم',
  month: 'المبيعات حسب الأسبوع',
};

interface Row {
  label: string;
  value: string;
}
export const kpis = (r: Report): Row[] => [
  { label: 'المبيعات', value: usd(r.sales) },
  { label: 'الربح قبل المصاريف', value: usd(r.profit) },
  { label: 'المصاريف', value: usd(r.spent) },
  { label: 'عدد الفواتير', value: String(r.count) },
  { label: 'معدّل الفاتورة', value: usd(r.average) },
];

/** Over a bar there is only room for whole dollars. */
export const bars = (r: Report) =>
  r.bars.map((b) => ({ ...b, text: `\u2066$${Math.round(b.value / 100).toLocaleString('en-US')}\u2069` }));

/** What the shelves are worth. Fewer than none is a count to put right, not a debt of the shelf. */
const worth = ({ items }: State): number => items.reduce((t, i) => t + Math.max(0, i.stock ?? 0) * i.cost, 0);

export const lists = (
  r: Report,
  s: State,
  nameOf: (id: string) => string,
): { title: string; rows: Row[] }[] => [
  { title: 'كيف دفعوا', rows: r.byPay.map((x) => ({ label: x.name, value: usd(x.value) })) },
  { title: 'مين باع', rows: r.byUser.map((x) => ({ label: nameOf(x.name), value: usd(x.value) })) },
  {
    title: 'البضاعة هلّق',
    rows: [
      { label: 'قيمتها بالكلفة', value: usd(worth(s)) },
      { label: 'قرّب يخلص', value: String(low(s.items).length) },
      { label: 'ديون الزباين', value: usd(outside(s.customers)) },
    ],
  },
  // not an expense, so it has its own place and never touches the profit
  { title: 'الصندوق', rows: [{ label: 'سحبنا منو', value: cash(r.taken) }] },
];
