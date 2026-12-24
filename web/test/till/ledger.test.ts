import { describe, expect, it } from 'vitest';
import type { Body, ShopEvent } from '../../src/domain/events.ts';
import { fold } from '../../src/domain/state.ts';
import { Book } from '../../src/data/book.ts';
import { Database, result } from '../../src/data/database.ts';
import { buriedIn, compact, emptyBase, stateOf, type Base, type Own } from '../../src/data/ledger.ts';
import { TillStore, type Answer, type Batch, type Snapshot } from '../../src/data/store.ts';
import { breadSaved, saleOf } from './shop.ts';
import { newDisk } from './tabs.ts';

const event = (id: string, body: Body = saleOf()): ShopEvent => ({ ...body, id, at: 1, by: 'u' });
const undone = (eventId: string) => event(`no-${eventId}`, { type: 'undone', eventId });
const own = (n: number, e: ShopEvent): Own => ({ n, event: e, accepted: true });
const limits = { keep: 3, max: 5 };
const sales = (n: number) => Array.from({ length: n }, (_, i) => event(`e${i + 1}`));
const more = (base: Base, events: ShopEvent[]): Base => {
  const start = base.tail.at(-1)?.seq ?? base.checkpoint.seq;
  return {
    ...base,
    tail: [...base.tail, ...events.map((e, i) => ({ seq: start + i + 1, mark: e.id, event: e }))],
  };
};

describe('compact', () => {
  it('stops before an event whose taking back the server has not settled', () => {
    const waiting = [own(1, undone('e2'))];
    const base = compact(more(emptyBase(0), sales(10)), waiting, limits);
    expect(base.checkpoint.seq).toBe(1);
    expect(stateOf(base, waiting).sales).toHaveLength(9);
    expect(stateOf(base, []).sales).toHaveLength(10); // the server refused it: the sale counts again
  });

  it('remembers what it left out, so it is not made again for it', () => {
    const events = [...sales(10), undone('e2')];
    const base = compact(more(emptyBase(0), events), [], limits);
    expect(base.checkpoint).toMatchObject({ seq: 8, undone: ['e2'] });
    expect(buriedIn(base)).toEqual([]);
    expect(stateOf(base, [])).toEqual(fold(events));
  });

  it('leaves out an event that comes after its own taking back', () => {
    const early = [undone('late'), ...sales(10)];
    const base = more(compact(more(emptyBase(0), early), [], limits), [event('late')]);
    expect(base.checkpoint.seq).toBeGreaterThan(1);
    expect(stateOf(base, [])).toEqual(fold([...early, event('late')]));
    expect(stateOf(base, []).sales).toHaveLength(10);
  });
});

const device = { id: 'd', name: 'كاشير', number: 1, branchId: 'b1', token: 't' };
const answer = (events: ShopEvent[]): Answer => ({
  accepted: [],
  rejected: [],
  events: events.map((e, i) => ({ seq: i + 1, mark: e.id, event: e })),
  more: false,
  people: [],
  branch: { name: 'محل' },
  subscription: { status: 'active' },
});
async function newStore(): Promise<TillStore> {
  const store = new TillStore(new Database(newDisk()));
  await store.enroll(device);
  return store;
}

it('does not take back what a checkpoint of another tab may hold already', async () => {
  const store = await newStore();
  const { event: sold } = await store.append('b1', 'u', saleOf());
  const batch = (await store.batch(500)) as Batch;
  await store.take(batch, answer([sold, ...sales(3)]));
  expect(await store.undo('b1', 'u', sold.id, 3)).toBeNull();
  expect(await store.undo('b1', 'u', sold.id, 4)).not.toBeNull();
});

const received: Body & { type: 'stockReceived' } = { type: 'stockReceived', itemId: 'bread', qty: 5 };
/** A book whose next look at the disk is held after reading, before the book hears of it. */
async function heldBook() {
  const store = await newStore();
  await store.append('b1', 'u', breadSaved);
  const book = new Book(store, limits);
  await book.refresh();
  const [reading, release] = [Promise.withResolvers<void>(), Promise.withResolvers<void>()];
  const look = store.snapshot.bind(store);
  store.snapshot = async (after): Promise<Snapshot> => {
    const snapshot = await look(after);
    reading.resolve();
    await release.promise;
    return snapshot;
  };
  return { store, book, read: reading.promise, release: release.resolve };
}

it('shows nothing of the old shop after the disk was emptied under an open tab', async () => {
  const name = newDisk();
  const db = new Database(name);
  const store = new TillStore(db);
  await store.enroll(device);
  const { event: sold } = await store.append('b1', 'u', saleOf());
  const book = new Book(store, limits);
  await store.take((await store.batch(500)) as Batch, answer([sold]));
  await store.append('b1', 'u', saleOf());
  await book.refresh();
  expect(book.state.sales).toHaveLength(2);
  await db.close();
  await result(indexedDB.deleteDatabase(name));
  await store.enroll({ ...device, branchId: 'b2' });
  await book.refresh();
  expect(book.state.sales).toEqual([]);
  expect(book.own).toEqual([]);
});

describe('a sale during a refresh', () => {
  it('stays when the refresh had read the disk before it', async () => {
    const { store, book, read, release } = await heldBook();
    const refreshing = book.refresh();
    await read;
    book.add(await store.append('b1', 'u', received));
    release();
    await refreshing;
    expect(book.state.items[0]?.stock).toBe(5);
    expect(book.undoable()?.type).toBe('stockReceived');
  });

  it('counts once when the refresh had found it already', async () => {
    const { store, book, release } = await heldBook();
    release();
    const written = await store.append('b1', 'u', received);
    await book.refresh();
    book.add(written);
    expect(book.state.items[0]?.stock).toBe(5);
  });
});
