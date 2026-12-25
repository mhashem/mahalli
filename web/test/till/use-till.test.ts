// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useTill } from '../../src/app/useTill.ts';
import { Till } from '../../src/data/till.ts';
import { FakeServer } from './fake-server.ts';
import { breadSaved, RANA, saleOf } from './shop.ts';
import { newDisk, newTill } from './tabs.ts';

afterEach(cleanup);

describe('useTill', () => {
  it('gives the screens the state, the people and the connection as they change', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    const { result } = renderHook(() => useTill(till));
    expect(result.current).toMatchObject({ ready: true, people: [RANA], user: RANA });
    await act(() => result.current.record(saleOf(2)));
    expect(result.current.state.sales).toHaveLength(1);
    await waitFor(() => expect(result.current.connection.pending).toBe(0));
    await act(() => result.current.undo());
    expect(result.current.state.sales).toEqual([]);
  });

  it('takes back only what it is asked to, and writes nothing of a list that has one wrong thing', async () => {
    const till = await newTill(new FakeServer());
    const { result } = renderHook(() => useTill(till));
    const first = await act(() => result.current.record(saleOf(1)));
    await act(() => result.current.record(saleOf(2)));
    expect(await act(() => result.current.undo(first.id))).toBe(false);
    expect(result.current.state.sales).toHaveLength(2);
    const bad = { type: 'spent', kind: 'x', amount: -1 } as const;
    await expect(result.current.recordAll([breadSaved, bad])).rejects.toThrow('أكبر من اللازم');
    expect(result.current.state.items).toEqual([]);
  });

  it('syncs at once when the network is back and when the page is shown', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    renderHook(() => useTill(till));
    for (const event of ['online', 'visibilitychange']) {
      server.down = true;
      await till.record(saleOf());
      await till.syncNow();
      expect(till.view.connection).toMatchObject({ status: 'offline', pending: 1 });
      server.down = false;
      const target = event === 'online' ? window : document;
      act(() => void target.dispatchEvent(new Event(event)));
      await waitFor(() => expect(till.view.connection).toMatchObject({ status: 'online', pending: 0 }), {
        timeout: 300, // sooner than the shortest wait
      });
    }
  });

  it('says when the disk cannot be read, and can try again', async () => {
    const broken = vi.spyOn(indexedDB, 'open').mockImplementation(() => {
      throw new Error('no');
    });
    const till = new Till({ name: newDisk(), fetch: new FakeServer().fetch });
    const { result } = renderHook(() => useTill(till));
    await waitFor(() => expect(result.current.problem).toContain('جرّب كمان مرة'));
    expect(result.current.ready).toBe(false);
    broken.mockRestore();
    await act(() => till.start());
    expect(result.current).toMatchObject({ ready: true, problem: null });
    await till.stop();
  });
});
