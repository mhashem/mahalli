// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { lazy } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ErrorBoundary } from '../src/app/ErrorBoundary.tsx';
import { go, Router, usePath } from '../src/app/router.tsx';
import { ToastHost, useToast } from '../src/app/ToastHost.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  history.replaceState(null, '', '/');
});

const door = (path: string, name: string) => ({
  path,
  screen: lazy(() => Promise.resolve({ default: () => <Where name={name} /> })),
});
function Where({ name }: { name: string }) {
  return <p>{`${name} ${usePath()}`}</p>;
}
const doors = [door('/', 'till'), door('/owner', 'owner'), door('/admin', 'admin')];

describe('Router', () => {
  it.each([
    ['/', 'till /'],
    ['/stock', 'till /stock'],
    ['/owner', 'owner /owner'],
    ['/owner/branches', 'owner /owner/branches'],
    ['/admin', 'admin /admin'],
    ['/ownership', 'till /ownership'],
  ])('%s opens %s', async (path, text) => {
    history.replaceState(null, '', path);
    render(<Router doors={doors} />);
    expect(await screen.findByText(text)).toBeTruthy();
  });
  it('follows go and the back button', async () => {
    render(<Router doors={doors} />);
    await screen.findByText('till /');
    act(() => go('/debts'));
    expect(await screen.findByText('till /debts')).toBeTruthy();
    act(() => history.back());
    expect(await screen.findByText('till /')).toBeTruthy();
  });
  it('leaves no way back when it replaces', () => {
    const before = history.length;
    act(() => go('/owner', { replace: true }));
    expect([location.pathname, history.length]).toEqual(['/owner', before]);
  });
});

describe('ErrorBoundary', () => {
  it('calms about the sales and offers to open again', () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const Broken = () => {
      throw new Error('boom');
    };
    render(
      <ErrorBoundary>
        <Broken />
      </ErrorBoundary>,
    );
    expect(screen.getByRole('alert').textContent).toContain('محفوظ');
    expect(screen.getByRole('button', { name: 'افتح من جديد' })).toBeTruthy();
    expect(screen.queryByText(/boom/)).toBeNull();
  });
});

describe('ToastHost', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  const undo = vi.fn();
  function Screen() {
    const say = useToast();
    return (
      <>
        <button onClick={() => say('تسجّلت الدفعة', undo)}>pay</button>
        <button onClick={() => say('انحفظ')}>save</button>
      </>
    );
  }
  const show = () =>
    render(
      <ToastHost>
        <Screen />
      </ToastHost>,
    );
  const tap = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
  const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

  it('stays 4 seconds in a live region that was there before', () => {
    show();
    const region = screen.getByRole('status');
    tap('save');
    expect(region.textContent).toBe('انحفظ');
    wait(3900);
    expect(region.textContent).toBe('انحفظ');
    wait(200);
    expect(region.textContent).toBe('');
  });
  it('takes back once and goes away', () => {
    show();
    tap('pay');
    tap('تراجع');
    expect(undo).toHaveBeenCalledOnce();
    expect(screen.queryByRole('button', { name: 'تراجع' })).toBeNull();
  });
  it('gives a new message its own 4 seconds', () => {
    show();
    tap('pay');
    wait(3000);
    tap('save');
    wait(3000);
    expect(screen.getByRole('status').textContent).toBe('انحفظ');
  });
  it('waits while a finger or the keyboard is on it', () => {
    show();
    tap('pay');
    act(() => screen.getByRole('button', { name: 'تراجع' }).focus());
    wait(10_000);
    expect(screen.getByRole('button', { name: 'تراجع' })).toBeTruthy();
    act(() => screen.getByRole('button', { name: 'تراجع' }).blur());
    wait(4100);
    expect(screen.queryByRole('button', { name: 'تراجع' })).toBeNull();
  });
});
