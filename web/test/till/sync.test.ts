import { describe, expect, it } from 'vitest';
import { Database } from '../../src/data/database.ts';
import { TillStore } from '../../src/data/store.ts';
import { fold } from '../../src/domain/state.ts';
import { FakeServer } from './fake-server.ts';
import { OPENED, breadSaved, saleOf } from './shop.ts';
import { closeTab, newDisk, newTill, onDisk, openTab } from './tabs.ts';

const ids = (list: { id: string }[]) => list.map((x) => x.id);

describe('sending', () => {
  it('sends 500 offline sales once and in order', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    server.down = true;
    const sold = [];
    for (let i = 0; i < 500; i++) sold.push(await till.record(saleOf()));
    expect(till.view.connection).toMatchObject({ pending: 500, status: 'offline' });
    server.down = false;
    await till.syncNow();
    expect(ids(server.events())).toEqual(ids(sold));
    expect([...server.branch().sent.values()]).toEqual(sold.map(() => 1));
    expect(till.view.connection).toMatchObject({ pending: 0, status: 'online' });
    expect(till.view.state.sales).toHaveLength(500);
  });

  it('doubles nothing when the answer is lost after the server stored it', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    server.loseAnswers = 1;
    const sold = await till.record(saleOf());
    await till.syncNow();
    if (till.view.connection.status === 'offline') await till.syncNow();
    expect(server.branch().sent.get(sold.id)).toBe(2);
    expect(ids(server.events())).toEqual([sold.id]);
    expect(till.view.state.sales).toHaveLength(1);
    expect(till.view.connection.pending).toBe(0);
  });

  it('counts an accepted event while it is still on its way back', async () => {
    const server = new FakeServer();
    const disk = newDisk();
    const till = await newTill(server, { disk });
    server.down = true;
    const sold = await till.record(saleOf());
    for (let i = 0; i < 3; i++) server.add({ ...OPENED, id: `o${i}` });
    server.down = false;
    server.pageDown = 1;
    const seen: number[] = [];
    till.subscribe(() => seen.push(till.view.state.sales.length));
    await till.syncNow();
    expect(new Set(seen)).toEqual(new Set([1]));
    expect(server.branch().sent.get(sold.id)).toBe(1);
    expect((await onDisk(disk)).own).toEqual([]);
  });

  it('keeps a call under the size the server takes', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    server.down = true;
    const line = saleOf().lines[0]!;
    for (let i = 0; i < 12; i++)
      await till.record({
        ...saleOf(),
        lines: Array.from({ length: 4000 }, () => ({ ...line, name: 'ل'.repeat(20) })),
      });
    server.down = false;
    await till.syncNow();
    expect(server.events()).toHaveLength(12);
    const sizes = server.calls.map((c) => Buffer.byteLength(JSON.stringify(c)));
    expect(Math.max(...sizes)).toBeLessThan(2_000_000);
    expect(server.calls.filter((c) => c.events.length).at(-1)?.pending).toBe(0);
  });
});

describe('several tills', () => {
  it('ends with the same state on two tills that sold offline', async () => {
    const server = new FakeServer();
    server.enroll('t1');
    server.add(OPENED);
    const [a, b] = [await newTill(server), await newTill(server, { token: 't2' })];
    await a.record(breadSaved);
    await a.record({ type: 'stockCounted', itemId: 'bread', qty: 5 });
    await a.syncNow();
    await b.syncNow();
    server.down = true;
    for (let i = 0; i < 4; i++) {
      await a.record(saleOf(1));
      await b.record(saleOf(2));
    }
    await b.undo();
    server.down = false;
    for (const t of [b, a, b]) await t.syncNow();
    expect(a.view.state).toEqual(b.view.state);
    expect(a.view.state.items[0]?.stock).toBe(5 - 4 - 6); // below zero is what happened
  });

  it('shows one tab what the other did, and gives each number once', async () => {
    const server = new FakeServer();
    const disk = newDisk();
    const one = await newTill(server, { disk });
    const two = await openTab(server, disk);
    await two.signIn('u-rana', '1234');
    await Promise.all(Array.from({ length: 20 }, (_, i) => (i % 2 ? one : two).record(saleOf())));
    await Promise.all([one.syncNow(), two.syncNow()]);
    await expect.poll(() => two.view.state.sales.length).toBe(20);
    await expect.poll(() => one.view.state).toEqual(two.view.state);
    const numbers = server.events().map((e) => (e.type === 'sold' ? e.no : 0));
    expect(numbers).toEqual(Array.from({ length: 20 }, (_, i) => 1_001_001 + i));
  });
});

it('finds what a tab wrote that was killed before it could tell, also with the network cut', async () => {
  const server = new FakeServer();
  const disk = newDisk();
  const till = await newTill(server, { disk });
  server.down = true;
  const db = new Database(disk);
  await new TillStore(db).append('b1', 'u-rana', saleOf());
  await db.close();
  await till.syncNow();
  expect(till.view.state.sales).toHaveLength(1);
});

describe('refusals', () => {
  it('waits with a kind of event that an older server does not know, and with taking it back', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    server.unknown = ['cashTaken'];
    const took = { type: 'cashTaken', tookU: 500, tookL: 0, note: '', rate: 89500 } as const;
    const first = await till.record(took);
    const mistake = await till.record(took);
    expect(await till.undo()).toBe(true);
    const sold = await till.record(saleOf());
    await till.syncNow();
    expect(ids(server.events())).toEqual([sold.id]);
    expect(till.view.rejected).toEqual([]);
    expect(till.view.connection.pending).toBe(3);
    server.unknown = [];
    await till.syncNow();
    expect(ids(server.events()).slice(0, 3)).toEqual([sold.id, first.id, mistake.id]);
    expect(till.view.connection.pending).toBe(0);
    expect(till.view.state.taken).toHaveLength(1);
    expect(till.view.state).toEqual(fold(server.events()));
  });

  it('keeps rejected events aside and counted, and sends the rest', async () => {
    const server = new FakeServer();
    server.bad = (e) => e.type === 'spent';
    const disk = newDisk();
    const till = await newTill(server, { disk });
    server.down = true;
    await till.record(saleOf());
    const spent = await till.record({ type: 'spent', kind: 'كهربا', amount: 500 });
    await till.record(saleOf());
    server.down = false;
    await till.syncNow();
    expect(server.events()).toHaveLength(2);
    expect(till.view.rejected).toEqual([{ event: spent, reason: 'bad' }]);
    expect(till.view.connection.pending).toBe(0);
    expect(till.view.state.spent).toEqual([]);
    await closeTab(till);
    expect((await openTab(server, disk)).view.rejected).toHaveLength(1);
  });

  it('stops at 401 and says so, goes on selling, and starts again with a new token', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    server.tokens.clear();
    await till.syncNow();
    expect(till.view.connection.status).toBe('refused');
    server.enroll('t9');
    const before = server.calls.length;
    await till.record(saleOf());
    await till.syncNow();
    expect(till.view.state.sales).toHaveLength(1);
    expect(till.view.connection).toMatchObject({ status: 'refused', pending: 1 });
    expect(server.calls).toHaveLength(before);
    await till.enroll({ id: 'd', name: 'كاشير', number: 1, branchId: 'b1', token: 't9' });
    await expect.poll(() => till.view.connection).toMatchObject({ status: 'online', pending: 0 });
    expect(server.events()).toHaveLength(1);
  });

  it('starts again when the new token comes while the old one is being refused', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    server.tokens.clear();
    const slow = server.pause();
    const syncing = till.syncNow();
    await slow.arrived;
    server.enroll('t9');
    await till.enroll({ id: 'd', name: 'كاشير', number: 1, branchId: 'b1', token: 't9' });
    slow.goOn();
    await syncing;
    await expect.poll(() => till.view.connection.status).toBe('online');
  });

  it('keeps what is too far ahead in time, sends what comes after it, and sends it when its time is right', async () => {
    const server = new FakeServer();
    const disk = newDisk();
    const till = await newTill(server, { disk });
    server.down = true;
    const early = new Set<string>();
    for (let i = 0; i < 500; i++) early.add((await till.record(saleOf())).id); // a full call
    await till.undo(); // goes with the next call: the server would refuse it, not knowing the sale
    const good = await till.record(saleOf());
    server.ahead = (e) => early.has(e.id);
    server.bad = (e) => e.type === 'undone' && !server.events().some((x) => x.id === e.eventId);
    server.down = false;
    await till.syncNow();
    expect(ids(server.events())).toEqual([good.id]);
    expect(till.view.connection).toMatchObject({ status: 'online', pending: 501 });
    expect(till.view.rejected).toEqual([]);
    expect(till.view.state.sales).toHaveLength(500);
    server.ahead = () => false;
    await till.syncNow();
    expect(server.events()).toHaveLength(502);
    expect(till.view.connection.pending).toBe(0);
    expect(till.view.state.sales).toHaveLength(500);
  });

  it('keeps back what belongs to something that waits, also when it would go with the next call', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    server.down = true;
    const customer = await till.record({ type: 'customerSaved', customerId: 'c', name: 'أبو حسن' });
    const sold = [];
    for (let i = 0; i < 499; i++) sold.push(await till.record(saleOf(1, `early-${i}`))); // a full call
    const early = new Set([customer, ...sold].map((e) => e.id));
    await till.record({ type: 'refunded', saleId: 'early-0' });
    await till.record({ type: 'debtPaid', customerId: 'c', amount: 500 });
    const owed = { amount: 800, owedU: 800, owedL: 0, rate: 89500 };
    await till.record({ type: 'debtBefore', customerId: 'c', ...owed });
    const good = await till.record(saleOf());
    server.ahead = (e) => early.has(e.id);
    server.down = false;
    await till.syncNow();
    expect(ids(server.events())).toEqual([good.id]);
    expect(till.view.connection).toMatchObject({ status: 'online', pending: 503 });
    server.ahead = () => false;
    await till.syncNow();
    expect(till.view.connection.pending).toBe(0);
    const { sales, customers } = fold(server.events());
    expect(sales.filter((s) => s.refunded).map((s) => s.saleId)).toEqual(['early-0']);
    expect(customers[0]!.balance).toBe(800 - 500);
    expect(till.view.state).toEqual(fold(server.events()));
  });

  it('goes on trying after a 401 that is not from our server', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    server.replies.push({ status: 401, body: 'a proxy' });
    await till.syncNow();
    expect(till.view.connection.status).toBe('offline');
    await till.syncNow();
    expect(till.view.connection.status).toBe('online');
  });

  it('takes a page that is not ours for no network', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    server.replies.push({ status: 200, body: { hello: 'café wifi' } });
    await till.syncNow();
    expect(till.view.connection.status).toBe('offline');
    await till.syncNow();
    expect(till.view.connection.status).toBe('online');
  });
});
