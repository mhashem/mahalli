import { describe, expect, it } from 'vitest';
import { fold } from '../../src/domain/state.ts';
import type { Till } from '../../src/data/till.ts';
import { FakeServer } from './fake-server.ts';
import { OPENED, breadSaved, saleOf } from './shop.ts';
import { closeTab, newDisk, newTill, openTab } from './tabs.ts';

const ids = (list: { id: string }[]) => list.map((x) => x.id);
async function sell(till: Till, count: number): Promise<string[]> {
  const sold = [];
  for (let i = 0; i < count; i++) sold.push((await till.record(saleOf())).id);
  return sold;
}

describe('a server put back from an older backup', () => {
  it('gets again every sale it lost, once and in order, and the tills agree', async () => {
    const server = new FakeServer();
    const disk = newDisk();
    const a = await newTill(server, { disk, limits: { keep: 2, max: 4 } });
    const other = await openTab(server, disk, { keep: 2, max: 4 });
    const b = await newTill(server, { token: 't2' });
    server.add(OPENED);
    const mine = await sell(a, 10);
    await a.syncNow();
    const theirs = await sell(b, 3);
    await b.syncNow();
    await a.syncNow();
    server.restore(5);
    mine.push(...(await sell(a, 3)));
    for (const t of [a, b, a]) await t.syncNow();
    const stored = ids(server.events());
    expect(stored.filter((id) => mine.includes(id))).toEqual(mine);
    expect(stored.filter((id) => theirs.includes(id))).toEqual(theirs);
    expect(stored).toHaveLength(17);
    for (const till of [a, b, other]) {
      await expect.poll(() => till.view.state).toEqual(fold(server.events()));
      expect(till.view.connection).toMatchObject({ pending: 0, status: 'online' });
    }
  });

  it('also when the same event lands on the same place in another log', async () => {
    const server = new FakeServer();
    server.enroll('t1');
    server.add(OPENED);
    const d = await newTill(server, { token: 't4' });
    const [a, b] = [await newTill(server), await newTill(server, { token: 't2' })];
    const made = [];
    for (const till of [a, b, a]) {
      made.push(...(await sell(till, 1)));
      await till.syncNow();
    }
    await b.syncNow();
    server.restore(1);
    made.push(...(await sell(d, 1)));
    await d.syncNow();
    await a.syncNow(); // opened, d1, a1, a2: the last is where b saw it before
    expect(server.events()[3]?.id).toBe(made[2]);
    for (const till of [b, a, d]) await till.syncNow();
    expect(ids(server.events()).toSorted()).toEqual(['opened', ...made].toSorted());
    for (const till of [a, b, d]) expect(till.view.state).toEqual(fold(server.events()));
  });

  it('also when it has grown past the till again', async () => {
    const server = new FakeServer();
    const [a, b] = [await newTill(server), await newTill(server, { token: 't2' })];
    const lost = await sell(a, 3);
    await a.syncNow();
    server.restore(0);
    await sell(b, 6);
    await b.syncNow();
    await a.syncNow();
    expect(ids(server.events())).toEqual(expect.arrayContaining(lost));
    expect(a.view.state).toEqual(fold(server.events()));
  });

  it('keeps the items on the screen when the network goes in the middle, and goes on from there', async () => {
    const server = new FakeServer();
    const disk = newDisk();
    const till = await newTill(server, { disk });
    server.add({ ...breadSaved, id: 'bread-saved', at: 1, by: 'u' });
    const sold = await sell(till, 6);
    await till.syncNow();
    server.restore(3);
    server.pageDown = 1;
    const shown: number[] = [];
    till.subscribe(() => shown.push(till.view.state.items.length));
    const slow = server.pause();
    const syncing = till.syncNow();
    await slow.arrived;
    slow.goOn();
    const second = server.pause(); // its first page of the new log
    await second.arrived;
    server.loseAnswers = 1;
    second.goOn();
    await syncing;
    expect(till.view.connection.status).toBe('offline');
    expect(till.view.state.sales).toHaveLength(6);
    await closeTab(till);
    const again = await openTab(server, disk);
    await again.syncNow();
    expect(new Set(shown)).toEqual(new Set([1]));
    expect(ids(server.events().slice(1))).toEqual(sold);
    expect(again.view.state).toEqual(fold(server.events()));
  });

  it('gets again what it had accepted but not sent down yet', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    server.down = true;
    for (let i = 0; i < 3; i++) server.add({ ...OPENED, id: `o${i}` });
    const sold = await till.record(saleOf());
    server.down = false;
    server.pageDown = 1;
    const first = server.pause();
    const syncing = till.syncNow();
    await first.arrived;
    first.goOn();
    const next = server.pause();
    await next.arrived; // the sale is accepted, and still has to come down
    server.restore(3);
    next.goOn();
    await syncing;
    await till.syncNow();
    expect(ids(server.events())).toContain(sold.id);
    expect(till.view.connection.pending).toBe(0);
  });

  it('waits like after any failure when the server only ever says that', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    await sell(till, 1);
    await till.syncNow();
    const handle = server.handle.bind(server);
    let refused = 0;
    server.handle = (token, body) => {
      if (body.after === 0) return handle(token, body);
      if (++refused > 20) server.down = true; // ends the test should it go round and round
      return { status: 409, body: { error: { code: 'log_changed', message: '' } } };
    };
    await till.syncNow();
    expect(till.view.connection.status).toBe('offline');
    expect(refused).toBe(2);
    expect(till.view.state.sales).toHaveLength(1);
  });
});
