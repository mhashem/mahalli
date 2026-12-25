// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { useEffect, useState } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { go } from '../src/app/router.tsx';
import { useBack } from '../src/ui/useBack.ts';

/** Three things that can lie over each other, as a payment lies over an invoice. */
const screenOf = { set: (_open: string[]) => {} };
const closed = vi.fn();
function Level({ name, open, onClose }: { name: string; open: boolean; onClose: () => void }) {
  useBack(open, onClose);
  return open ? <p>{name}</p> : null;
}
function Screen() {
  const [open, setOpen] = useState<string[]>([]);
  useEffect(() => void (screenOf.set = setOpen), []);
  const close = (name: string) => {
    closed(name);
    setOpen((now) => now.filter((n) => n !== name));
  };
  return ['invoice', 'payment', 'sheet'].map((name) => (
    <Level key={name} name={name} open={open.includes(name)} onClose={() => close(name)} />
  ));
}
/** jsdom goes through the history a moment later, as a browser does. */
const quiet = () => act(() => new Promise((done) => setTimeout(done, 30)));
const show = async (...open: string[]) => {
  act(() => screenOf.set(open));
  await quiet();
};
const move = async (by: number) => {
  history.go(by);
  await quiet();
};
const shown = () => screen.queryAllByText(/./).flatMap((e) => (e.tagName === 'P' ? [e.textContent] : []));

beforeEach(() => {
  history.pushState(null, '', '/before'); // one Back too many ends here
  history.pushState(null, '', '/start');
  render(<Screen />);
});
afterEach(async () => {
  cleanup();
  await quiet();
  closed.mockClear();
});

it('closes what is on top, one thing at a time, and stays on the page', async () => {
  await show('invoice');
  await show('invoice', 'payment');
  await show('invoice', 'payment', 'sheet');
  await move(-1);
  expect(shown()).toEqual(['invoice', 'payment']);
  await move(-1);
  expect(shown()).toEqual(['invoice']);
  await move(-1);
  expect(shown()).toEqual([]);
  expect([location.pathname, history.state]).toEqual(['/start', null]);
  expect(closed.mock.calls.flat()).toEqual(['sheet', 'payment', 'invoice']);
});

it('does not bring anything back with Forward, and Back still closes what is opened next', async () => {
  await show('invoice');
  await show('invoice', 'payment');
  await show(); // finished with a button
  await move(1);
  expect(shown()).toEqual([]);
  await show('invoice');
  await move(-1);
  expect(shown()).toEqual([]);
  expect(location.pathname).toBe('/start');
});

it('a thing that takes the place of another costs no second Back', async () => {
  await show('sheet');
  await show('payment');
  await move(-1);
  expect(shown()).toEqual([]);
  expect(history.state).toBeNull();
});

it('something opened right after another was closed can still be closed', async () => {
  await show('sheet');
  act(() => screenOf.set([]));
  await act(() => Promise.resolve()); // the way back has begun and has not arrived
  act(() => screenOf.set(['invoice']));
  await quiet();
  expect(shown()).toEqual(['invoice']);
  await move(-1);
  expect(shown()).toEqual([]);
  expect(location.pathname).toBe('/start');
});

it('closing with a button leaves the address as it is now', async () => {
  await show('invoice', 'payment');
  act(() => go('/stock', { replace: true }));
  await show('invoice');
  expect(location.pathname).toBe('/stock');
  await move(-1);
  expect(shown()).toEqual([]);
});
