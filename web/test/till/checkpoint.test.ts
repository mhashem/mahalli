import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { Body, ShopEvent } from '../../src/domain/events.ts';
import { pay, spend } from '../../src/domain/payment.ts';
import { fold, STATE_VERSION } from '../../src/domain/state.ts';
import { Database } from '../../src/data/database.ts';
import { TillStore } from '../../src/data/store.ts';
import { FakeServer } from './fake-server.ts';
import { OPENED, breadSaved, saleOf } from './shop.ts';
import { closeTab, newDisk, newTill, onDisk, openTab } from './tabs.ts';

const limits = { keep: 5, max: 10 };
const foreign = (id: string, body = saleOf()): ShopEvent => ({ ...body, no: 1, id, at: 5, by: 'u2' });
const undone = (eventId: string): ShopEvent => ({
  type: 'undone',
  eventId,
  id: `no-${eventId}`,
  at: 6,
  by: 'u2',
});

async function savedCheckpoint(disk: string) {
  const db = new Database(disk);
  const checkpoint = await new TillStore(db).checkpoint();
  await db.close();
  return checkpoint;
}
async function longLog() {
  const server = new FakeServer();
  const disk = newDisk();
  server.enroll('t1');
  server.add(OPENED);
  for (let i = 0; i < 40; i++) server.add(foreign(`f${i}`));
  const till = await newTill(server, { disk, limits });
  await expect.poll(async () => (await savedCheckpoint(disk))?.seq).toBeGreaterThan(20);
  return { server, disk, till };
}

describe('the checkpoint', () => {
  it('is what a start begins from', async () => {
    const { server, disk, till } = await longLog();
    await closeTab(till);
    server.down = true;
    const saved = (await savedCheckpoint(disk))!;
    // a mark that only a start from the checkpoint can show
    const db = new Database(disk);
    await new TillStore(db).saveCheckpoint({ ...saved, state: { ...saved.state, shop: 'من الملخّص' } });
    await db.close();
    expect((await openTab(server, disk, limits)).view.state.shop).toBe('من الملخّص');
  });

  it('is made again when another till takes back something inside it, now and at the next start', async () => {
    const { server, disk, till } = await longLog();
    await closeTab(till); // it keeps the old checkpoint on disk
    server.add(undone('f3'));
    const again = await openTab(server, disk, limits);
    await again.syncNow();
    expect(again.view.state).toEqual(fold(server.events()));
    expect(again.view.state.sales).toHaveLength(39);
    await closeTab(again);
    server.down = true;
    expect((await openTab(server, disk, limits)).view.state).toEqual(fold(server.events()));
  });

  it('is dropped when the version of the sum changed', async () => {
    const { server, disk, till } = await longLog();
    await closeTab(till);
    const saved = (await savedCheckpoint(disk))!;
    const db = new Database(disk);
    const wrong = { ...saved, version: STATE_VERSION - 1, state: { ...saved.state, sales: [] } };
    await new TillStore(db).saveCheckpoint(wrong);
    await db.close();
    expect((await openTab(server, disk, limits)).view.state).toEqual(fold(server.events()));
  });
});

it('puts own unsent events after what others did meanwhile', async () => {
  const server = new FakeServer();
  const till = await newTill(server);
  await till.record(breadSaved);
  await till.syncNow();
  server.bad = () => true; // the count below does not get in
  server.down = true;
  await till.record({ type: 'stockCounted', itemId: 'bread', qty: 7 });
  server.add({ type: 'stockCounted', itemId: 'bread', qty: 100, id: 'theirs', at: 1, by: 'u2' });
  server.pageDown = 1;
  expect(till.view.state.items[0]?.stock).toBe(7);
  server.down = false;
  server.bad = () => false;
  await till.syncNow();
  expect(till.view.state.items[0]?.stock).toBe(7); // the server has it after theirs
  expect(till.view.state).toEqual(fold(server.events()));
});

it('goes on when a newer till sends a kind of event it does not know', async () => {
  const server = new FakeServer();
  const disk = newDisk();
  const till = await newTill(server, { disk });
  server.add({ type: 'fromTheFuture', id: 'x', at: 1, by: 'u' } as unknown as ShopEvent);
  server.add(foreign('f1'));
  await till.syncNow();
  expect(till.view.state.sales).toHaveLength(1);
  // it is kept as it came, so the till counts it from the day it is updated
  expect((await onDisk(disk)).log.map((x) => x.event.type)).toEqual(['fromTheFuture', 'sold']);
});

/** One of every kind that changes the state. */
const EVERYTHING: Body[] = [
  { type: 'branchOpened', name: 'محل', rate: 89500, openU: 10000, openL: 500_000 },
  { type: 'rateSet', rate: 90000 },
  { type: 'optionsSet', options: { print: true, cashierDiscount: false, blindCount: false } },
  breadSaved,
  { ...breadSaved, item: { ...breadSaved.item, id: 'gone' } },
  { type: 'itemRemoved', itemId: 'gone' },
  { type: 'stockCounted', itemId: 'bread', qty: 30 },
  { type: 'stockReceived', itemId: 'bread', qty: 5 },
  { type: 'customerSaved', customerId: 'c1', name: 'أبو حسن' },
  { ...saleOf(3, 's1'), no: 1001 },
  { ...saleOf(2, 's2'), no: 2_001_002, pay: 'debt', customerId: 'c1', paidU: 0 },
  { type: 'refunded', saleId: 's1' },
  { type: 'debtPaid', customerId: 'c1', amount: 50 },
  { type: 'debtBefore', customerId: 'c1', amount: 1117, owedU: 0, owedL: 1_000_000, rate: 89500 },
  { type: 'debtPaid', customerId: 'c1', ...pay(1000, { u: 0, l: 1_000_000 }, 90000) },
  { type: 'spent', kind: 'كهربا', amount: 500 },
  { type: 'spent', kind: 'مي', ...spend({ u: 100, l: 90_000 }, 90000) },
  { type: 'supplierBilled', name: 'الفرن', amount: 4000 },
  { type: 'supplierPaid', name: 'الفرن', amount: 1500 },
  { type: 'supplierPaid', name: 'الفرن', ...pay(1000, { u: 0, l: 900_000 }, 90000) },
  { type: 'cashTaken', tookU: 2000, tookL: 100_000, note: 'لصاحب المحل', rate: 90000 },
  { type: 'shiftClosed', countedU: 9000, countedL: 500_000 },
];
it('has a new STATE_VERSION when the same events add up to something else', () => {
  const state = fold(EVERYTHING.map((body, i) => ({ ...body, id: `e${i}`, at: i, by: 'u' })));
  const print = createHash('sha256').update(JSON.stringify(state)).digest('hex').slice(0, 16);
  // It fails? Raise STATE_VERSION in domain/state.ts, or tills go on from sums of the old kind. Then change this.
  expect([STATE_VERSION, print]).toEqual([4, '3dff5e4195d8f719']);
});
