import { describe, expect, it } from 'vitest';
import { parseLira } from '../../src/domain/money.ts';
import { typedCents, typedCount, typedLira, typedRate } from '../../src/till/kit/typed.ts';

describe('an amount that is typed', () => {
  it('is nothing yet when the box is empty, and that is not a mistake', () => {
    for (const read of [typedCents, typedLira, typedCount, typedRate])
      expect(read(' ')).toEqual({ value: null });
  });
  it('reads dollars, also in Arabic digits', () => {
    expect(typedCents('1.50')).toEqual({ value: 150 });
    expect(typedCents('١٫٥')).toEqual({ value: 150 });
    expect(typedCents('0')).toEqual({ value: 0 });
  });
  it('reads lira with dots or commas between the thousands', () => {
    for (const text of ['3000000', '3,000,000', '3.000.000', '٣٠٠٠٠٠٠'])
      expect(typedLira(text).value).toBe(3e6);
    expect(parseLira('67.500')).toBe(67_500);
    expect(parseLira('67500.00')).toBe(67_500);
  });
  it.each([
    [typedCents, 'خبز'],
    [typedCents, '-5'],
    [typedCents, '1000000.01'],
    [typedLira, '1.5'],
    [typedLira, '1000000000001'],
    [typedCount, '2.5'],
    [typedCount, '1000001'],
    [typedRate, '0'],
    [typedRate, '10000001'],
  ])('says what to do about what the server would refuse: %o %s', (read, text) => {
    const { value, problem } = read(text);
    expect(value).toBeNull();
    expect(problem).toMatch(/\p{Script=Arabic}/u);
  });
});
