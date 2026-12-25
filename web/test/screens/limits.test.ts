import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { Body } from '../../src/domain/events.ts';
import { refusal } from '../../src/domain/limits.ts';
import { histories } from '../histories.ts';

const file = readFileSync(new URL('../../../fixtures/limits.json', import.meta.url), 'utf8');
const cases = JSON.parse(file) as { name: string; body: Body; refused: string | null }[];

describe('what the server refuses (fixtures/limits.json, which the server reads too)', () => {
  it.each(cases)('$name', ({ body, refused }) => expect(refusal(body)).toBe(refused));
  it('takes every event of the made-up histories', () => {
    const wrong = histories().flatMap((h) => h.events.filter((e) => refusal(e) !== null));
    expect(wrong).toEqual([]);
  });
});
