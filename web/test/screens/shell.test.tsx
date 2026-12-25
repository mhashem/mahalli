// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { SCREENS, type Screen } from '../../src/till/screens.ts';
import { Shell } from '../../src/till/shell/Shell.tsx';
import { OWNER } from './shop.ts';

vi.mock('../../src/data/clock.ts', () => ({ clockAhead: () => Promise.resolve(null) }));
globalThis.fetch = () => Promise.reject(new Error('no network'));
afterEach(() => {
  cleanup();
  history.replaceState(null, '', '/');
});
const all: Screen[] = SCREENS.map((s) => ({ ...s, show: () => <p>{`شاشة ${s.id}`}</p> }));
const enrolling = {
  busy: false,
  problem: null,
  code: '',
  fresh: false,
  enroll: () => Promise.resolve(true),
  welcomed: () => {},
};
const open = (user = OWNER) => render(<Shell user={user} enrolling={enrolling} screens={all} />);
const go = (name: string) => fireEvent.click(screen.getAllByRole('button', { name }).at(-1)!);

it('opens each screen at an address of its own, and what does not fit on a phone from «المزيد»', () => {
  open();
  expect(screen.getByText('شاشة sell')).toBeTruthy();
  go('بضاعة');
  expect([location.pathname, screen.getByText('شاشة stock') !== null]).toEqual(['/stock', true]);
  go('المزيد');
  expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('المزيد');
  go('مصاريف');
  expect(screen.getByText('شاشة expenses')).toBeTruthy();
});

it('does not open a screen that is not for this person, whatever the address says', () => {
  history.replaceState(null, '', '/reports');
  open({ ...OWNER, role: 'cashier' });
  expect(screen.getByText('شاشة sell')).toBeTruthy();
  expect(screen.queryByRole('button', { name: 'تقارير' })).toBeNull();
});
