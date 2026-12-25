// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';
import { useTill } from '../../src/app/useTill.ts';
import { FakeServer } from '../till/fake-server.ts';
import { saleOf } from '../till/shop.ts';
import { newTill } from '../till/tabs.ts';

afterEach(cleanup);

it('nothing the server refuses is written, whatever screen asks', async () => {
  const till = await newTill(new FakeServer());
  const { result } = renderHook(() => useTill(till));
  await expect(result.current.record({ ...saleOf(1), total: 74 })).rejects.toThrow('أكبر من اللازم');
  await expect(result.current.record({ type: 'spent', kind: 'x'.repeat(201), amount: 1 })).rejects.toThrow();
  expect(till.view.state).toMatchObject({ sales: [], spent: [] });
});

it('a tap sees an event before the screen is drawn again', async () => {
  const till = await newTill(new FakeServer());
  const { result } = renderHook(() => useTill(till));
  const drawn = result.current;
  await act(async () => {
    await drawn.record(saleOf(1));
    expect(drawn.state.sales).toHaveLength(0);
    expect(drawn.newest().sales).toHaveLength(1);
  });
});
