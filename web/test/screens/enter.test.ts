// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { readCode, takeCode } from '../../src/till/enter/enroll.ts';
import { rightPin, waitLeft, wrongPin } from '../../src/till/enter/pin-guard.ts';

const CODE = 'a1'.repeat(32);
afterEach(() => {
  localStorage.clear();
  history.replaceState(null, '', '/');
});

describe('the code of a new till', () => {
  it.each([
    ['alone', CODE],
    ['with spaces', `  ${CODE}\n`],
    ['in an address', `https://example.com/#enroll=${CODE}`],
  ])('is read %s', (_, text) => expect(readCode(text)).toBe(CODE));
  it.each(['', 'خبز', '1234', `${CODE} ${CODE}`])('is not in «%s»', (text) =>
    expect(readCode(text)).toBeNull(),
  );
  it('is taken out of the address, also when it is broken', () => {
    history.replaceState(null, '', `/?a=1#enroll=${CODE}`);
    const entries = history.length;
    expect(takeCode()).toBe(CODE);
    expect([location.pathname + location.search + location.hash, history.length]).toEqual(['/?a=1', entries]);
    history.replaceState(null, '', '/#enroll=x');
    expect(takeCode()).toBeNull();
    expect(location.hash).toBe('');
  });
});

describe('wrong PINs', () => {
  it('wait 30 seconds after the fifth, and then give five more', () => {
    for (let i = 0; i < 4; i++) wrongPin(1000);
    expect(waitLeft(1000)).toBe(0);
    wrongPin(1000);
    expect([waitLeft(1000), waitLeft(30_999), waitLeft(31_000)]).toEqual([30_000, 1, 0]);
    wrongPin(31_000);
    expect(waitLeft(31_000)).toBe(0);
  });
  it('are forgotten after a right one', () => {
    for (let i = 0; i < 4; i++) wrongPin(1000);
    rightPin();
    wrongPin(1000);
    expect(waitLeft(1000)).toBe(0);
  });
  it('are not forgiven by another wrong one, typed in a second tab during the wait', () => {
    for (let i = 0; i < 6; i++) wrongPin(1000);
    expect(waitLeft(1000)).toBe(30_000);
  });
  it('never wait longer when the clock was put back', () => {
    for (let i = 0; i < 5; i++) wrongPin(9_000_000);
    expect(waitLeft(0)).toBe(30_000);
    expect(waitLeft(30_000)).toBe(0);
  });
});
