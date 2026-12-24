import type { Body, ShopEvent, User } from '../domain/events.ts';
import { empty, lastUndoable, STATE_VERSION } from '../domain/state.ts';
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
/** The last number this device gave to an event and to an invoice, and the last event it made. */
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
  device: Device | null;
  head: Head;
  directory: Directory;
  log: Stored[];
  own: Own[];
  aside: Rejected[];
}
export interface Batch {
  device: Device;
  after: number;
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

const NEW_HEAD: Head = { n: 0, no: empty().lastNo, last: null };
export const NO_DIRECTORY: Directory = { people: [], branch: null, subscription: null, syncedAt: null };
const MAX_BYTES = 1_500_000; // the server refuses a body over 2 MB

type Meta = { device: Device; head: Head; cursor: number; directory: Directory };
const read = <K extends keyof Meta>(tx: IDBTransaction, key: K): Promise<Meta[K] | undefined> =>
  result(tx.objectStore('meta').get(key) as IDBRequest<Meta[K] | undefined>);
const write = <K extends keyof Meta>(tx: IDBTransaction, key: K, value: Meta[K]) =>
  tx.objectStore('meta').put(value, key);
const all = <T>(tx: IDBTransaction, store: StoreName, range?: IDBKeyRange): Promise<T[]> =>
  result(tx.objectStore(store).getAll(range) as IDBRequest<T[]>);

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
        write(tx, 'device', device);
      },
      'strict',
    );
  }

  private async leaveBranch(tx: IDBTransaction): Promise<void> {
    const own = await all<Own>(tx, 'outbox');
    if (own.some((x) => !x.accepted)) throw new TillError('unsent');
    const head = (await read(tx, 'head')) ?? NEW_HEAD;
    for (const name of ['meta', 'log', 'outbox', 'checkpoint']) tx.objectStore(name).clear();
    write(tx, 'head', { ...NEW_HEAD, n: head.n }); // `n` never starts again: tabs tell newer from older by it
  }

  /** Writes one event. An invoice gets its number here, where two tabs cannot take the same one. */
  append(branchId: string, by: string, body: Recordable): Promise<Own> {
    return this.writing(async (tx) => {
      const head = await this.headOf(tx, branchId);
      return this.put(tx, head, by, body.type === 'sold' ? { ...body, no: head.no + 1 } : body);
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
    if ((await read(tx, 'device'))?.branchId !== branchId) throw new TillError('no_device');
    return (await read(tx, 'head')) ?? NEW_HEAD;
  }

  private put(tx: IDBTransaction, head: Head, by: string, body: Body): Own {
    const event: ShopEvent = { ...body, id: crypto.randomUUID(), at: Date.now(), by };
    const own: Own = { n: head.n + 1, event, accepted: false };
    tx.objectStore('outbox').put(own);
    write(tx, 'head', { n: own.n, no: event.type === 'sold' ? event.no : head.no, last: event });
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
   * put off in this round: they must not stop what comes after them, except the taking back of one of them.
   */
  batch(limit: number, held: ReadonlySet<string> = new Set()): Promise<Batch | null> {
    return this.db.run(['meta', 'outbox'], 'readonly', async (tx) => {
      const device = await read(tx, 'device');
      if (!device) return null;
      const unsent = (await all<Own>(tx, 'outbox')).filter((x) => !x.accepted).map((x) => x.event);
      const free = unsent.filter((e) => !held.has(e.type === 'undone' ? e.eventId : e.id) && !held.has(e.id));
      const events = fitting(free, limit);
      const after = (await read(tx, 'cursor')) ?? 0;
      return {
        device,
        after,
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
      if ((await read(tx, 'device'))?.branchId !== batch.device.branchId) return;
      const cursor = (await read(tx, 'cursor')) ?? 0;
      if (batch.after > cursor) return; // the till left the branch and came back meanwhile: this would leave a gap
      const fresh = answer.events.filter((x) => x.seq > cursor);
      for (const x of fresh) tx.objectStore('log').put(x);
      await this.settle(tx, answer);
      const head = (await read(tx, 'head')) ?? NEW_HEAD;
      const numbers = fresh.map(({ event }) => (event.type === 'sold' ? event.no : 0));
      write(tx, 'head', { ...head, no: numbers.reduce((a, b) => Math.max(a, b), head.no) });
      write(tx, 'cursor', fresh.at(-1)?.seq ?? cursor);
      const { people, branch, subscription } = answer;
      write(tx, 'directory', { people, branch, subscription, syncedAt: Date.now() });
    });
  }

  private async settle(tx: IDBTransaction, { accepted, rejected, events }: Answer): Promise<void> {
    const arrived = new Set(events.map((x) => x.event.id));
    const taken = new Set(accepted);
    const reasons = new Map(rejected.map((x) => [x.id, x.reason]));
    const outbox = tx.objectStore('outbox');
    for (const own of await all<Own>(tx, 'outbox')) {
      const { id } = own.event;
      const reason = reasons.get(id);
      if (reason !== undefined) tx.objectStore('aside').put({ event: own.event, reason });
      if (reason !== undefined || arrived.has(id)) outbox.delete(own.n);
      else if (taken.has(id)) outbox.put({ ...own, accepted: true });
    }
  }

  snapshot(after: number): Promise<Snapshot> {
    return this.db.run(['meta', 'log', 'outbox', 'aside'], 'readonly', async (tx) => {
      const [device, head, directory, log, own, aside] = await Promise.all([
        read(tx, 'device'),
        read(tx, 'head'),
        read(tx, 'directory'),
        all<Stored>(tx, 'log', IDBKeyRange.lowerBound(after, true)),
        all<Own>(tx, 'outbox'),
        all<Rejected>(tx, 'aside'),
      ]);
      return {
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
