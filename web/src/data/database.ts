import { TillError } from './errors.ts';

export type StoreName = 'meta' | 'log' | 'outbox' | 'aside' | 'checkpoint';

export const result = <T>(q: IDBRequest<T>): Promise<T> =>
  new Promise((resolve, reject) => {
    q.addEventListener('success', () => resolve(q.result));
    q.addEventListener('error', () => reject(q.error));
  });

const finished = (tx: IDBTransaction): Promise<void> =>
  new Promise((resolve, reject) => {
    tx.addEventListener('complete', () => resolve());
    tx.addEventListener('abort', () => reject(tx.error));
  });

function create(db: IDBDatabase): void {
  db.createObjectStore('meta');
  db.createObjectStore('log', { keyPath: 'seq' }).createIndex('id', 'event.id');
  db.createObjectStore('outbox', { keyPath: 'n' });
  db.createObjectStore('aside', { keyPath: 'event.id' });
  db.createObjectStore('checkpoint');
}

const open = (name: string): Promise<IDBDatabase> =>
  new Promise((resolve, reject) => {
    const q = indexedDB.open(name, 1);
    q.addEventListener('upgradeneeded', () => create(q.result));
    q.addEventListener('success', () => resolve(q.result));
    q.addEventListener('error', () => reject(q.error));
    q.addEventListener('blocked', () => reject(new TillError('blocked')));
  });

function abort(tx: IDBTransaction): void {
  try {
    tx.abort();
  } catch {
    // it had already ended by itself
  }
}

function problem(cause: unknown): TillError {
  if (cause instanceof TillError) return cause;
  const full = cause instanceof Error && cause.name === 'QuotaExceededError';
  return new TillError(full ? 'disk_full' : 'storage', { cause });
}

/** IndexedDB with promises. What `run` wrote is on disk when it resolves; when it rejects nothing was written. */
export class Database {
  private readonly name: string;
  private opening: Promise<IDBDatabase> | null = null;
  constructor(name: string) {
    this.name = name;
  }

  async run<T>(
    stores: StoreName[],
    mode: 'readonly' | 'readwrite',
    work: (tx: IDBTransaction) => Promise<T>,
    durability: IDBTransactionDurability = 'relaxed',
  ): Promise<T> {
    try {
      const db = await this.open();
      return await this.attempt(db.transaction(stores, mode, { durability }), work);
    } catch (e) {
      throw problem(e);
    }
  }

  private async attempt<T>(tx: IDBTransaction, work: (tx: IDBTransaction) => Promise<T>): Promise<T> {
    const end = finished(tx);
    end.catch(() => {}); // `work` may fail first, and then nobody waits for the end
    try {
      const value = await work(tx);
      await end;
      return value;
    } catch (e) {
      abort(tx);
      throw tx.error ?? e; // a full disk fails the transaction, and its requests only say "aborted"
    }
  }

  private open(): Promise<IDBDatabase> {
    this.opening ??= open(this.name).then(
      (db) => {
        // the browser may close it, for example when the person clears the site's data: open again next time
        db.addEventListener('close', () => (this.opening = null));
        return db;
      },
      (e: unknown) => {
        this.opening = null;
        throw e;
      },
    );
    return this.opening;
  }

  async close(): Promise<void> {
    (await this.opening)?.close();
    this.opening = null;
  }
}
