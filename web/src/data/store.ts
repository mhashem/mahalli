import type { Body, ShopEvent, User } from '../domain/events.ts';
import { lastOf } from '../domain/invoice.ts';
import { lastUndoable, STATE_VERSION } from '../domain/state.ts';
import { Waiting } from '../domain/waiting.ts';
import { result, type Database, type StoreName } from './database.ts';
import { TillError } from './errors.ts';
import type { Checkpoint, Own, Stored } from './ledger.ts';

/** This till, as the answer that enrolled it said. */
export interface Device {
  id: string;
  name: string;
  number: number;
  branchId: string;
  token: string;
}
/** Taken back only through `undo`, which knows what may be. */
export type Recordable = Exclude<Body, { type: 'undone' }>;
/** The last number this device gave to an event, the highest invoice of its own, and the last event it made. */
export interface Head {
  n: number;
  no: number;
  last: ShopEvent | null;
}
export interface Directory {
  people: User[];
  branch: { name: string } | null;
  subscription: { status: string } | null;
  syncedAt: number | null;
}
export interface Rejected {
  event: ShopEvent;
  reason: string;
}
/** Everything a tab needs, read in one go so that no event is seen twice or missed. */
export interface Snapshot {
  /** Which log this is: see `Checkpoint`. */
  era: number;
  device: Device | null;
  head: Head;
  directory: Directory;
  log: Stored[];
  own: Own[];
  aside: Rejected[];
}
export interface Batch {
  device: Device;
  era: number;
  after: number;
  /** The mark of the event at `after`, by which the server knows that its log is still the one we pulled. */
  afterMark: string | null;
  events: ShopEvent[];
  /** How many the server lacks after these. */
  pending: number;
  /** How many of those can go in the next call of this round. */
  left: number;
}
export interface Answer {
  accepted: string[];
  rejected: { id: string; reason: string }[];
  /** Refused for now, because their time is too far ahead: they stay in the outbox. */
  retry?: string[];
  events: Stored[];
  more: boolean;
  people: User[];
  branch: { name: string };
  subscription: { status: string };
}

const NEW_HEAD: Head = { n: 0, no: 0, last: null };
export const NO_DIRECTORY: Directory = { people: [], branch: null, subscription: null, syncedAt: null };
const MAX_BYTES = 1_500_000; // the server refuses a body over 2 MB

type Meta = { device: Device; era: number; head: Head; cursor: number; directory: Directory };
const read = <K extends keyof Meta>(tx: IDBTransaction, key: K): Promise<Meta[K] | undefined> =>
  result(tx.objectStore('meta').get(key) as IDBRequest<Meta[K] | undefined>);
const write = <K extends keyof Meta>(tx: IDBTransaction, key: K, value: Meta[K]) =>
  tx.objectStore('meta').put(value, key);
const all = <T>(tx: IDBTransaction, store: StoreName, range?: IDBKeyRange): Promise<T[]> =>
  result(tx.objectStore(store).getAll(range) as IDBRequest<T[]>);

const numbersIn = (events: readonly { event: ShopEvent }[]): number[] =>
  events.flatMap(({ event }) => (event.type === 'sold' ? [event.no] : []));

const headAfter = (head: Head, { n, event }: Own): Head => ({
  n,
  no: event.type === 'sold' ? event.no : head.no,
  last: event,
});

/** What need not wait: neither put off itself, nor about something in one that is. */
function freeOf(events: ShopEvent[], held: ReadonlySet<string>): ShopEvent[] {
  const waiting = new Waiting();
  return events.filter((e) => {
    const free = !held.has(e.id) && !waiting.holds(e);
    if (!free) waiting.add(e);
    return free;
  });
}

/** The first events that fit in one call. */
function fitting(events: ShopEvent[], limit: number): ShopEvent[] {
  const bytes = new TextEncoder();
  let size = 0;
  const end = events.findIndex((e, i) => {
    size += bytes.encode(JSON.stringify(e)).length + 1;
    return i >= limit || (i > 0 && size > MAX_BYTES);
  });
  return end === -1 ? events : events.slice(0, end);
}

/**
 * What a till keeps on disk. Every method is one IndexedDB transaction, and those wait for each other across
 * tabs. That is what keeps two tabs from giving the same number, and an event from being both own and stored.
 */
export class TillStore {
  private readonly db: Database;
  constructor(db: Database) {
    this.db = db;
  }

  /** Ties this browser to a branch. The same branch again only gets the new token and keeps everything. */
  enroll(device: Device): Promise<void> {
    return this.db.run(
      ['meta', 'log', 'outbox', 'checkpoint'],
      'readwrite',
      async (tx) => {
        const old = await read(tx, 'device');
        if (old && old.branchId !== device.branchId) await this.leaveBranch(tx);
        // by chance, so that a tab from before the disk was emptied sees that this is another log
        if (!old) write(tx, 'era', 1 + Math.floor(Math.random() * 2 ** 40));
        write(tx, 'device', device);
        if (old && old.number !== device.number) await this.countAgain(tx, device.number);
      },
      'strict',
    );
  }

  /** With another number the till goes on in another series, which it may know already, sent or not. */
  private async countAgain(tx: IDBTransaction, till: number): Promise<void> {
    const head = (await read(tx, 'head')) ?? NEW_HEAD;
    const known = [...(await all<Stored>(tx, 'log')), ...(await all<Own>(tx, 'outbox'))];
    write(tx, 'head', { ...head, no: lastOf(till, numbersIn(known)) });
  }

  private async leaveBranch(tx: IDBTransaction): Promise<void> {
    const own = await all<Own>(tx, 'outbox');
    if (own.some((x) => !x.accepted)) throw new TillError('unsent');
    const head = (await read(tx, 'head')) ?? NEW_HEAD;
    const era = (await read(tx, 'era')) ?? 0;
    for (const name of ['meta', 'log', 'outbox', 'checkpoint']) tx.objectStore(name).clear();
    write(tx, 'era', era + 1);
    write(tx, 'head', { ...NEW_HEAD, n: head.n }); // `n` never starts again: tabs tell newer from older by it
  }

  /** Writes one event. An invoice gets its number here, where two tabs cannot take the same one. */
  append(branchId: string, by: string, body: Recordable): Promise<Own> {
    return this.writing(async (tx) => this.next(tx, await this.headOf(tx, branchId), by, body));
  }

  /** Writes events in their order, all of them or none. */
  appendAll(branchId: string, by: string, bodies: readonly Recordable[]): Promise<Own[]> {
    return this.writing(async (tx) => {
      let head = await this.headOf(tx, branchId);
      const made: Own[] = [];
      for (const body of bodies) {
        const own = this.next(tx, head, by, body);
        head = headAfter(head, own);
        made.push(own);
      }
      return made;
    });
  }

  /** Takes back `eventId` if it is still the last thing this device did and is near enough. */
  undo(branchId: string, by: string, eventId: string, keep: number): Promise<Own | null> {
    return this.writing(async (tx) => {
      const head = await this.headOf(tx, branchId);
      const isLast = head.last?.id === eventId && lastUndoable([head.last]);
      if (!isLast || !(await this.isNear(tx, eventId, keep))) return null;
      return this.put(tx, head, by, { type: 'undone', eventId });
    });
  }

  /** On disk for good when it resolves: the shop's power can go out right after. */
  private writing<T>(work: (tx: IDBTransaction) => Promise<T>): Promise<T> {
    return this.db.run(['meta', 'outbox', 'log'], 'readwrite', work, 'strict');
  }

  private async headOf(tx: IDBTransaction, branchId: string): Promise<Head> {
    // another tab may have moved this till to another branch a moment ago
    const device = await read(tx, 'device');
    if (device?.branchId !== branchId) throw new TillError('no_device');
    const head = (await read(tx, 'head')) ?? NEW_HEAD;
    return { ...head, no: lastOf(device.number, [head.no]) };
  }

  private next(tx: IDBTransaction, head: Head, by: string, body: Recordable): Own {
    return this.put(tx, head, by, body.type === 'sold' ? { ...body, no: head.no + 1 } : body);
  }

  private put(tx: IDBTransaction, head: Head, by: string, body: Body): Own {
    const event: ShopEvent = { ...body, id: crypto.randomUUID(), at: Date.now(), by };
    const own: Own = { n: head.n + 1, event, accepted: false };
    tx.objectStore('outbox').put(own);
    write(tx, 'head', headAfter(head, own));
    return own;
  }

  private async isNear(tx: IDBTransaction, id: string, keep: number): Promise<boolean> {
    const own = await all<Own>(tx, 'outbox');
    if (own.some((x) => x.event.id === id)) return true;
    const seq = await result(tx.objectStore('log').index('id').getKey(id));
    return typeof seq === 'number' && seq > ((await read(tx, 'cursor')) ?? 0) - keep;
  }

  /**
   * What to send next, the oldest first. Null when this browser is not a till. `held` are the ids the server
   * put off in this round: they must not stop what comes after them, except what belongs to one of them.
   */
  batch(limit: number, held: ReadonlySet<string> = new Set()): Promise<Batch | null> {
    return this.db.run(['meta', 'outbox', 'log'], 'readonly', async (tx) => {
      const device = await read(tx, 'device');
      if (!device) return null;
      const unsent = (await all<Own>(tx, 'outbox')).filter((x) => !x.accepted).map((x) => x.event);
      const free = freeOf(unsent, held);
      const events = fitting(free, limit);
      const after = (await read(tx, 'cursor')) ?? 0;
      const last = await result(tx.objectStore('log').get(after) as IDBRequest<Stored | undefined>);
      return {
        device,
        era: (await read(tx, 'era')) ?? 0,
        after,
        afterMark: last?.mark ?? null,
        events,
        pending: unsent.length - events.length,
        left: free.length - events.length,
      };
    });
  }

  /**
   * Stores an answer, all of it or nothing. An own event leaves the outbox in the same moment as it enters the
   * log, so it always counts exactly once. The same answer twice, or an older one, changes nothing.
   */
  take(batch: Batch, answer: Answer): Promise<void> {
    return this.db.run(['meta', 'log', 'outbox', 'aside'], 'readwrite', async (tx) => {
      if (((await read(tx, 'era')) ?? 0) === batch.era) await this.absorb(tx, answer);
    });
  }

  /**
   * The server's log was put back from a backup, and `answer` holds the whole new one. This device's own events
   * wait to be sent again, except those the new log has. In one step, so the screen never shows half a shop.
   */
  replaceLog(batch: Batch, answer: Answer): Promise<void> {
    return this.db.run(['meta', 'log', 'outbox', 'aside', 'checkpoint'], 'readwrite', async (tx) => {
      if (((await read(tx, 'era')) ?? 0) !== batch.era) return; // another tab did it, or the till moved
      for (const { n, event } of await all<Stored>(tx, 'log'))
        if (n !== undefined) tx.objectStore('outbox').put({ n, event, accepted: false } satisfies Own);
      tx.objectStore('log').clear();
      tx.objectStore('checkpoint').clear();
      write(tx, 'era', batch.era + 1);
      write(tx, 'cursor', 0);
      await this.absorb(tx, answer);
    });
  }

  private async absorb(tx: IDBTransaction, answer: Answer): Promise<void> {
    const cursor = (await read(tx, 'cursor')) ?? 0;
    const own = await all<Own>(tx, 'outbox');
    const places = new Map(own.map((x) => [x.event.id, x.n]));
    const fresh = answer.events.filter((x) => x.seq > cursor);
    for (const { seq, mark, event } of fresh) {
      const n = places.get(event.id);
      tx.objectStore('log').put(
        (n === undefined ? { seq, mark, event } : { seq, mark, event, n }) satisfies Stored,
      );
    }
    this.settle(tx, own, answer);
    const head = (await read(tx, 'head')) ?? NEW_HEAD;
    const till = (await read(tx, 'device'))?.number ?? 0;
    write(tx, 'head', { ...head, no: lastOf(till, [head.no, ...numbersIn(fresh)]) });
    write(tx, 'cursor', fresh.at(-1)?.seq ?? cursor);
    const { people, branch, subscription } = answer;
    write(tx, 'directory', { people, branch, subscription, syncedAt: Date.now() });
  }

  private settle(tx: IDBTransaction, waiting: Own[], { accepted, rejected, events, more }: Answer): void {
    const arrived = new Set(events.map((x) => x.event.id));
    const taken = new Set(accepted);
    const reasons = new Map(rejected.map((x) => [x.id, x.reason]));
    const outbox = tx.objectStore('outbox');
    for (const own of waiting) {
      const { id } = own.event;
      const reason = reasons.get(id);
      if (reason !== undefined) tx.objectStore('aside').put({ event: own.event, reason });
      if (reason !== undefined || arrived.has(id)) {
        outbox.delete(own.n);
        continue;
      }
      // when nothing more is to come and it did not come, the server has lost it since: it goes again
      const still = more && (own.accepted || taken.has(id));
      if (still !== own.accepted) outbox.put({ ...own, accepted: still });
    }
  }

  snapshot(after: number): Promise<Snapshot> {
    return this.db.run(['meta', 'log', 'outbox', 'aside'], 'readonly', async (tx) => {
      const [era, device, head, directory, log, own, aside] = await Promise.all([
        read(tx, 'era'),
        read(tx, 'device'),
        read(tx, 'head'),
        read(tx, 'directory'),
        all<Stored>(tx, 'log', IDBKeyRange.lowerBound(after, true)),
        all<Own>(tx, 'outbox'),
        all<Rejected>(tx, 'aside'),
      ]);
      return {
        era: era ?? 0,
        device: device ?? null,
        head: head ?? NEW_HEAD,
        directory: directory ?? NO_DIRECTORY,
        log,
        own,
        aside,
      };
    });
  }

  hasStored(ids: string[]): Promise<boolean> {
    return this.db.run(['log'], 'readonly', async (tx) => {
      const index = tx.objectStore('log').index('id');
      const keys = await Promise.all(ids.map((id) => result(index.getKey(id))));
      return keys.some((k) => k !== undefined);
    });
  }

  /** Null when there is none, or when it was made by a version that added up differently. */
  checkpoint(): Promise<Checkpoint | null> {
    return this.db.run(['checkpoint'], 'readonly', async (tx) => {
      const c = await result(tx.objectStore('checkpoint').get('last') as IDBRequest<Checkpoint | undefined>);
      return c?.version === STATE_VERSION ? c : null;
    });
  }

  saveCheckpoint(c: Checkpoint): Promise<void> {
    return this.db.run(['checkpoint'], 'readwrite', async (tx) => {
      tx.objectStore('checkpoint').put(c, 'last');
    });
  }
}
