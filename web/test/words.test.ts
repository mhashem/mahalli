import { describe, expect, it } from 'vitest';
import { ago, counted, date, daysUntil, WORDS } from '../src/domain/words.ts';

const NOW = Date.UTC(2026, 3, 10, 12);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe('counted', () => {
  it.each([
    [0, 'ولا فرع'],
    [1, 'فرع واحد'],
    [2, 'فرعين'],
    [3, '3 فروع'],
    [10, '10 فروع'],
    [11, '11 فرع'],
    [100, '100 فرع'],
    [103, '103 فروع'],
    [1200, '1,200 فرع'],
  ])('%i', (n, text) => expect(counted(n, WORDS.branch)).toBe(text));
});

describe('ago', () => {
  it.each([
    [0, 'هلّق'],
    [-5 * MINUTE, 'هلّق'], // the clock of this computer may be behind
    [59_000, 'هلّق'],
    [MINUTE, 'من دقيقة'],
    [2 * MINUTE, 'من دقيقتين'],
    [59 * MINUTE, 'من 59 دقيقة'],
    [HOUR, 'من ساعة'],
    [5 * HOUR + 59 * MINUTE, 'من 5 ساعات'],
    [47 * HOUR, 'من 47 ساعة'],
    [2 * DAY, 'من يومين'],
    [40 * DAY, 'من 40 يوم'],
  ])('%i', (ms, text) => expect(ago(NOW - ms, NOW)).toBe(text));
});

describe('daysUntil', () => {
  it.each([
    [14 * DAY, 14],
    [14 * DAY - 1, 14], // a trial of 14 days says 14 on its first day
    [1, 1],
    [-1, 0],
    [-6 * DAY - HOUR, -6],
  ])('%i', (ms, days) => expect(daysUntil(NOW + ms, NOW)).toBe(days));
});

it('writes a date with the day first', () => {
  expect(date(new Date(2026, 3, 9, 15).getTime())).toBe('9/4/2026');
});
