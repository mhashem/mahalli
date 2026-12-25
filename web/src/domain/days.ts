import type { Cents } from './money.ts';

/** Days are `YYYY-MM-DD`, as the reports take and give them. */
export type Day = string;

/** Which day it is by the clock of a shop: its owner may be in another country. */
export const dayIn = (timeZone: string, at = Date.now()): Day =>
  new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(
    at,
  );

/** «25/12/2026، 21:30» by the clock of the shop, so that it falls on the day the reports count it in */
export const momentIn = (timeZone: string, at: number): string =>
  new Intl.DateTimeFormat('en-GB', {
    timeZone,
    day: 'numeric',
    month: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
    .format(at)
    .replace(', ', '، ');

const noon = (day: Day) => new Date(`${day}T12:00:00Z`);
export function addDays(day: Day, by: number): Day {
  const d = noon(day);
  d.setUTCDate(d.getUTCDate() + by);
  return d.toISOString().slice(0, 10);
}
/** «9/4» */
export const shortDay = (day: Day): string => `${noon(day).getUTCDate()}/${noon(day).getUTCMonth() + 1}`;

const NAMES = ['الأحد', 'الاثنين', 'الثلاثاء', 'الأربعاء', 'الخميس', 'الجمعة', 'السبت'];
const nameOf = (day: Day) => NAMES[noon(day).getUTCDay()] ?? day;

export interface Bar {
  label: string;
  value: Cents;
}
/** The most a chart has room for on a phone */
const MOST = 8;
const groups = <T>(all: readonly T[], size: number): T[][] =>
  Array.from({ length: Math.ceil(all.length / size) }, (_, i) => all.slice(i * size, (i + 1) * size));
const total = (all: readonly { sales: Cents }[]) => all.reduce((sum, x) => sum + x.sales, 0);

export const daysInBar = (days: number): number => Math.ceil(days / MOST);
/** A bar for each day of a week. More days share a bar, which has the name of its first. */
export function dayBars(days: readonly { day: Day; sales: Cents }[]): Bar[] {
  if (days.length <= 7) return days.map((d) => ({ label: nameOf(d.day), value: d.sales }));
  return groups(days, daysInBar(days.length)).map((g) => ({
    label: shortDay(g[0]?.day ?? ''),
    value: total(g),
  }));
}
/** The 24 hours, three in a bar */
export const hourBars = (hours: readonly { hour: number; sales: Cents }[]): Bar[] =>
  groups(hours, 24 / MOST).map((g) => ({ label: `${g[0]?.hour}:00`, value: total(g) }));

const round = new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
/** For the top of a narrow bar: «$850», «$1.2K» */
export const shortUsd = (c: Cents): string => {
  const dollars = c / 100;
  return `\u2066$${(Math.abs(dollars) < 999.5 ? whole : round).format(dollars)}\u2069`;
};
