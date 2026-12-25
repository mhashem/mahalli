// @vitest-environment jsdom
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { newCart } from '../../src/domain/sale.ts';
import { newFlow, type Flow } from '../../src/till/sell/flow.ts';

/** The locks of one browser, for pages that are loaded one after the other here. */
let waiting: (() => void)[] = [];
let taken = false;
const request = (_name: string, work: () => Promise<void>) => {
  const start = () => {
    taken = true;
    void work();
  };
  if (taken) waiting.push(start);
  else start();
  return Promise.resolve();
};
/** A page that opens: its memory and its tab are new, the device is the same. */
async function open() {
  vi.resetModules();
  sessionStorage.clear();
  const page = await import('../../src/till/sell/kept.ts');
  page.keepOnDevice('b1');
  return page;
}
/** The page that keeps the invoice is closed: the next one in the row takes over. */
const close = () => {
  taken = false;
  waiting.shift()?.();
};
const making: Flow = { ...newFlow(), open: true, cart: { ...newCart(), qty: { bread: 2 } } };

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal('navigator', { locks: { request } });
  localStorage.clear();
  waiting = [];
  taken = false;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it('an invoice is there when the app opens again within the hour', async () => {
  (await open()).keep('b1', making);
  close();
  vi.advanceTimersByTime(59 * 60_000);
  expect((await open()).kept('b1')).toEqual(making);
});

it('after an hour, or for another branch, it is not', async () => {
  (await open()).keep('b1', making);
  close();
  expect((await open()).kept('b2')).toEqual(newFlow());
  close();
  vi.advanceTimersByTime(61 * 60_000);
  expect((await open()).kept('b1')).toEqual(newFlow());
});

it('a finished sale is not offered again, and the invoice that waits aside is', async () => {
  const page = await open();
  page.keep('b1', making);
  page.keep('b1', { ...newFlow(making.cart), step: 'done' });
  close();
  const next = await open();
  expect(next.kept('b1')).toEqual(newFlow(making.cart));
  next.keep('b1', { ...newFlow(), step: 'done' });
  close();
  expect((await open()).kept('b1')).toEqual(newFlow());
});

it('a second page does not get the invoice of one that is still open', async () => {
  (await open()).keep('b1', making);
  const second = await open();
  expect(second.kept('b1')).toEqual(newFlow());
  second.keep('b1', { ...making, cart: { ...newCart(), qty: { milk: 1 } } });
  sessionStorage.clear();
  close();
  expect(second.kept('b1')).toEqual(making);
});

it('a full disk does not stop the till, and leaves no older invoice behind', async () => {
  const page = await open();
  page.keep('b1', making);
  const full = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(function (this: Storage) {
    if (this === localStorage) throw new DOMException('full', 'QuotaExceededError');
  });
  expect(() => page.keep('b1', { ...making, open: false })).not.toThrow();
  full.mockRestore();
  close();
  expect((await open()).kept('b1')).toEqual(newFlow());
});
