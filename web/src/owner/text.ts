import type { Role } from '../domain/events.ts';
import { addDays, dayIn, type Day } from '../domain/days.ts';
import { ago, counted, daysUntil, WORDS } from '../domain/words.ts';
import type { Branch, Device, Me, User } from './types.ts';

export const ROLES: Record<Role, string> = { cashier: 'كاشير', manager: 'مدير', owner: 'صاحب محل' };
const TILLS = ['ولا كاسة', 'كاسة وحدة', 'كاستين', 'كاسات', 'كاسة'] as const;
const INVOICES = ['ولا فاتورة', 'فاتورة وحدة', 'فاتورتين', 'فواتير', 'فاتورة'] as const;
const PIECES = ['ولا قطعة', 'قطعة وحدة', 'قطعتين', 'قطع', 'قطعة'] as const;
const WAITING = [
  '',
  'بيعة ناطرة توصل',
  'بيعتين ناطرين يوصلوا',
  'بيعات ناطرين يوصلوا',
  'بيعة ناطرين يوصلوا',
] as const;
export const tills = (n: number): string => counted(n, TILLS);
export const invoices = (n: number): string => counted(n, INVOICES);
export const pieces = (n: number): string => counted(n, PIECES);

/** A Lebanese number as people read it out; any other as it is. */
export const phone = (e164 = ''): string =>
  e164.replace(/^\+961(\d)(\d{3})(\d{3})$/, '0$1 $2 $3').replace(/^\+961(\d\d)(\d{3})(\d{3})$/, '$1 $2 $3');

export const seen = (at: number | null): string => (at === null ? 'بعدها ما اتصلت' : `آخر اتصال ${ago(at)}`);
export const deviceLine = (d: Device): string =>
  [seen(d.lastSeenAt), counted(d.pending, WAITING)].filter(Boolean).join('، ');
export const branchLine = (b: Branch): string =>
  b.active ? [b.area !== b.name && b.area, tills(b.devices)].filter(Boolean).join('، ') : 'موقّف';

/** «الحمرا وجبيل»: where someone works */
export function reaches(user: User, branches: readonly Branch[]): string {
  if (user.role === 'owner') return 'كل الفروع';
  const names = branches.filter((b) => user.branchIds.includes(b.id)).map((b) => b.name);
  return names.length > 0 ? names.join('، ') : 'ولا فرع بعد';
}

export function subscription({ status, until }: Me['subscription']): { title: string; text: string } {
  const left = daysUntil(until);
  if (status === 'late') {
    const since = left < 0 ? ` من ${counted(-left, WORDS.day)}` : '';
    return { title: `خلص اشتراكك${since}`, text: 'البيع عندك بيضل ماشي. احكينا لنجدّدو سوا.' };
  }
  const days = `باقي ${counted(Math.max(1, left), WORDS.day)}`;
  return status === 'trial'
    ? { title: days, text: 'عم تجرّب ببلاش. منحكي سوا قبل ما تخلص.' }
    : { title: days, text: 'اشتراكك ماشي.' };
}
/** Worth a word on the first page */
export const soonOver = ({ status, until }: Me['subscription']): boolean =>
  status === 'late' || daysUntil(until) <= 5;

export type Range = 'today' | 'yesterday' | 'week' | '30' | 'days';
export const RANGES: { id: Range; label: string }[] = [
  { id: 'today', label: 'اليوم' },
  { id: 'yesterday', label: 'مبارح' },
  { id: 'week', label: '7 أيام' },
  { id: '30', label: '30 يوم' },
  { id: 'days', label: 'غير أيام' },
];
export const rangeOf = (typed: string | null): Range => RANGES.find((r) => r.id === typed)?.id ?? 'today';

/** The clock that says which day it is: that of the first branch, as on the server */
export const zoneOf = (me: Me): string => me.branches[0]?.timezone ?? 'Asia/Beirut';

const DAY = /^\d{4}-\d\d-\d\d$/;
/** From which day to which, for the shop's clock. `days` takes what they chose, or the last week. */
export function daysOf(query: URLSearchParams, zone: string): { from: Day; to: Day } {
  const today = dayIn(zone);
  const chosen = (name: string, or: Day) => {
    const day = query.get(name) ?? '';
    return DAY.test(day) ? day : or;
  };
  const back = { today: 0, yesterday: -1, week: -6, '30': -29 };
  const range = rangeOf(query.get('range'));
  if (range === 'days') return { from: chosen('from', addDays(today, -6)), to: chosen('to', today) };
  return { from: addDays(today, back[range]), to: range === 'yesterday' ? addDays(today, -1) : today };
}

/** «9 المسا» */
export function hourName(hour: number): string {
  if (hour === 0) return '12 نص الليل';
  if (hour === 12) return '12 الضهر';
  const part = hour < 5 ? 'بالليل' : hour < 12 ? 'الصبح' : hour < 17 ? 'بعد الضهر' : 'المسا';
  return `${hour % 12} ${part}`;
}
