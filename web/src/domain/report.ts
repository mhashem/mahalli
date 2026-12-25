import { invoiceLabel } from './invoice.ts';
import { toLira, type Cash, type Cents } from './money.ts';
import type { Pay } from './events.ts';
import type { Sale, State } from './state.ts';

export type Period = 'day' | 'week' | 'month';
export const PAY_NAMES: Record<Pay, string> = {
  usd: 'كاش دولار',
  lbp: 'كاش ليرة',
  card: 'بطاقة',
  debt: 'عالدفتر',
};
const DAYS = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const midnight = (t: number, back = 0) => {
  const d = new Date(t);
  return new Date(d.getFullYear(), d.getMonth(), d.getDate() - back).getTime();
};
export interface Bar {
  label: string;
  value: Cents;
}
export interface Report {
  from: number;
  sales: Cents;
  profit: Cents;
  spent: Cents;
  /** Notes that went out of the drawer without being an expense */
  taken: Cash;
  count: number;
  average: Cents;
  bars: Bar[];
  top: { name: string; qty: number }[];
  byPay: { name: string; value: Cents }[];
  byUser: { name: string; value: Cents }[];
}

const sum = <T>(a: T[], f: (x: T) => number) => a.reduce((t, x) => t + f(x), 0);
function group<T>(a: T[], key: (x: T) => string, val: (x: T) => number) {
  const m = new Map<string, number>();
  a.forEach((x) => m.set(key(x), (m.get(key(x)) ?? 0) + val(x)));
  return [...m].map(([name, value]) => ({ name, value })).toSorted((p, q) => q.value - p.value);
}

const total = (v: Sale[]) => sum(v, (x) => x.total);
const monthDay = (d: Date, day: number) => new Date(d.getFullYear(), d.getMonth(), day).getTime();
const between = (v: Sale[], label: string, a: number, b: number): Bar => ({
  label,
  value: total(v.filter((x) => x.at >= a && x.at < b)),
});
const START: Record<Period, (now: number) => number> = {
  day: (now) => midnight(now),
  week: (now) => midnight(now, 6),
  month: (now) => monthDay(new Date(now), 1),
};
const pair = (t: number) => new Date(t).getHours() & ~1;
const BARS: Record<Period, (v: Sale[], now: number) => Bar[]> = {
  day: (v) => {
    const hours = v.map((x) => pair(x.at));
    const first = Math.min(8, ...new Set(hours));
    const last = Math.max(18, ...new Set(hours));
    return Array.from({ length: (last - first) / 2 + 1 }, (_, i) => first + i * 2).map((h) => ({
      label: String(h),
      value: total(v.filter((x) => pair(x.at) === h)),
    }));
  },
  week: (v, now) =>
    [6, 5, 4, 3, 2, 1, 0].map((back) => {
      const from = midnight(now, back);
      return between(
        v,
        back ? (DAYS[new Date(from).getDay()] ?? '') : 'اليوم',
        from,
        midnight(now, back - 1),
      );
    }),
  month: (v, now) => {
    const d = new Date(now);
    return Array.from({ length: Math.ceil(d.getDate() / 7) }, (_, i) =>
      between(v, `أسبوع ${i + 1}`, monthDay(d, 1 + i * 7), monthDay(d, 8 + i * 7)),
    );
  },
};

export function report(s: State, period: Period, now: number): Report {
  const from = START[period](now);
  const v = s.sales.filter((x) => !x.refunded && x.at >= from && x.at <= now);
  const sales = total(v);
  const lines = v.flatMap((x) => x.lines);
  const spent = s.spent.filter((x) => x.at >= from && x.at <= now);
  const taken = s.taken.filter((x) => x.at >= from && x.at <= now);
  return {
    from,
    sales,
    profit: sales - sum(lines, (l) => l.qty * l.cost),
    spent: sum(spent, (x) => x.amount),
    taken: { u: sum(taken, (x) => x.u), l: sum(taken, (x) => x.l) },
    count: v.length,
    average: v.length ? Math.round(sales / v.length) : 0,
    bars: BARS[period](v, now),
    top: group(
      lines,
      (l) => l.name,
      (l) => l.qty,
    )
      .slice(0, 5)
      .map((x) => ({ name: x.name, qty: x.value })),
    byPay: (Object.keys(PAY_NAMES) as Pay[]).map((p) => ({
      name: PAY_NAMES[p],
      value: total(v.filter((x) => x.pay === p)),
    })),
    byUser: group(
      v,
      (x) => x.by,
      (x) => x.total,
    ),
  };
}

/** A cell that starts like a formula is written as text, so a product name can never run in Excel. */
const cell = (x: string | number) => {
  const t = String(x),
    safe = typeof x === 'string' && /^[=+\-@\t\r]/.test(t) ? `'${t}` : t;
  return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};
export function toCsv(s: State, r: Report, nameOf: (userId: string) => string = (x) => x): string {
  const rows: (string | number)[][] = [
    ['فاتورة', 'التاريخ', 'مين باع', 'كيف دفع', 'المجموع بالدولار', 'سعر الصرف', 'المجموع بالليرة', 'مرتجعة'],
  ];
  s.sales
    .filter((x) => x.at >= r.from)
    .forEach((x) =>
      rows.push([
        invoiceLabel(x.no),
        new Date(x.at).toLocaleString('en-GB'),
        nameOf(x.by),
        PAY_NAMES[x.pay],
        (x.total / 100).toFixed(2),
        x.rate,
        toLira(x.total, x.rate),
        x.refunded ? 'إيه' : '',
      ]),
    );
  rows.push([], ['مجموع المبيعات', '', '', '', (r.sales / 100).toFixed(2)]);
  return '\ufeff' + rows.map((x) => x.map(cell).join(',')).join('\r\n');
}
