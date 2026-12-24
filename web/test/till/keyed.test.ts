import { expect, it } from 'vitest';
import { Keyed } from '../../src/domain/keyed.ts';

it('keeps the order and the content of a Map, before and after it makes an index', () => {
  const start = Array.from({ length: 6 }, (_, i) => ({ id: `k${i}`, n: 0 }));
  const map = new Map(start.map((x) => [x.id, x]));
  const keyed = new Keyed(start, (x) => x.id);
  for (let i = 1; i < 60; i++) {
    const id = `k${(i * 7) % 11}`;
    if (i % 4 === 0) {
      map.delete(id);
      keyed.delete(id);
    } else {
      map.set(id, { id, n: i });
      keyed.set({ id, n: i });
    }
    expect(keyed.get(id)).toEqual(map.get(id));
    expect(keyed.list()).toEqual([...map.values()]);
  }
  expect(start).toHaveLength(6);
  expect(start.every((x) => x.n === 0)).toBe(true);
});
