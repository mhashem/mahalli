import { describe, expect, it } from 'vitest';
import { addDays, dayBars, dayIn, hourBars, momentIn, shortUsd } from '../src/domain/days.ts';

describe('dayIn', () => {
  it('is the day by the clock of the shop, not of this phone', () => {
    const at = Date.UTC(2026, 0, 1, 22, 30);
    expect(dayIn('Asia/Beirut', at)).toBe('2026-01-02');
    expect(dayIn('America/Sao_Paulo', at)).toBe('2026-01-01');
    expect(momentIn('Asia/Beirut', at)).toMatch(/^0?2\/0?1\/2026، 00:30$/);
  });
});

describe('addDays', () => {
  it.each([
    ['2026-01-01', -1, '2025-12-31'],
    ['2026-02-28', 1, '2026-03-01'],
    ['2026-03-30', -6, '2026-03-24'], // the clocks change in between
  ])('%s and %i', (day, by, then) => expect(addDays(day, by)).toBe(then));
});

const sum = (bars: { value: number }[]) => bars.reduce((t, b) => t + b.value, 0);
const days = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ day: addDays('2026-01-01', i), sales: (i + 1) * 7 }));

describe('dayBars', () => {
  it('names the days of a week', () => {
    const bars = dayBars(days(7));
    expect(bars.map((b) => b.label)).toEqual([
      'الخميس',
      'الجمعة',
      'السبت',
      'الأحد',
      'الاثنين',
      'الثلاثاء',
      'الأربعاء',
    ]);
  });
  it.each([1, 7, 8, 9, 30, 31, 400])('of %i days are at most 8, and lose nothing', (n) => {
    const bars = dayBars(days(n));
    expect(bars.length).toBeLessThanOrEqual(8);
    expect(sum(bars)).toBe(days(n).reduce((t, d) => t + d.sales, 0));
    expect(new Set(bars.map((b) => b.label)).size).toBe(bars.length);
  });
});

describe('hourBars', () => {
  it('puts 24 hours in 8 bars', () => {
    const bars = hourBars(Array.from({ length: 24 }, (_, hour) => ({ hour, sales: hour })));
    expect(bars.map((b) => b.value)).toEqual([3, 12, 21, 30, 39, 48, 57, 66]);
    expect(bars[3]?.label).toBe('9:00');
  });
});

describe('shortUsd', () => {
  it.each([
    [0, '$0'],
    [99, '$1'],
    [84_950, '$850'],
    [123_400, '$1.2K'],
  ])('%i', (cents, text) => expect(shortUsd(cents).replace(/[\u2066\u2069]/g, '')).toBe(text));
});
