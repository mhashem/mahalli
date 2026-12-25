import type { ShopEvent, User } from '../domain/events.ts';
import type { State } from '../domain/state.ts';
import { Book } from './book.ts';
import { Database } from './database.ts';
import { TillError } from './errors.ts';
import { Exchange } from './exchange.ts';
import { LIMITS, type Limits } from './ledger.ts';
import { checkPin } from './pin.ts';
import { TillStore, type Device, type Recordable, type Rejected } from './store.ts';
import { Syncer, type SyncStatus } from './syncer.ts';

export interface Connection {
  /** `refused`: the owner stopped this device's token. Selling goes on; a new `enroll` starts sync again. */
  status: SyncStatus;
  /** Events the server does not have yet. */
  pending: number;
  lastSyncAt: number | null;
}
/** Everything the screens may know. A new object whenever something changed. */
export interface TillView {
  /** False until the disk was read once. Show nothing of the shop before that. */
  ready: boolean;
  /** Why the disk could not be read, in words for the person. */
  problem: string | null;
  /** Null: this browser is not a till yet. */
  device: Omit<Device, 'token'> | null;
  branch: { name: string } | null;
  subscription: { status: string } | null;
  people: User[];
  /** Who is selling. A reload asks for the PIN again. */
  user: User | null;
  state: State;
  /** What `undo` would take back now. */
  undoable: ShopEvent | null;
  connection: Connection;
  /** Events the server can never take. They do not count in `state`. */
  rejected: Rejected[];
  /** False: the browser may delete the data when the device is nearly full. */
  persistent: boolean;
}
export interface TillParts {
  name?: string;
  fetch?: typeof fetch;
  limits?: Limits;
}

type Written<B extends Recordable> = Extract<ShopEvent, { type: B['type'] }>;

/** Only one tab syncs at a time. Browsers without locks still double nothing: ids and transactions see to it. */
const alone = <T>(name: string, signal: AbortSignal, work: () => Promise<T>): Promise<T> =>
  navigator.locks ? navigator.locks.request(name, { signal }, work) : work();

const withoutToken = ({ id, name, number, branchId }: Device): Omit<Device, 'token'> => ({
  id,
  name,
  number,
  branchId,
});

/** One till in one tab: writes to disk first, shows it, and syncs behind the cashier's back. */
export class Till {
  view: TillView;
  private readonly limits: Limits;
  private readonly database: Database;
  private readonly store: TillStore;
  private readonly book: Book;
  private readonly syncer: Syncer;
  private readonly tabs: BroadcastChannel;
  private readonly listeners = new Set<() => void>();
  private started: Promise<void> | null = null;
  private signedIn: { person: User; branchId: string } | null = null;
  private status: SyncStatus = 'connecting';
  private refusedToken: string | null = null;
  private persistent = false;
  private problem: string | null = null;
  private ready = false;

  constructor({ name = 'mahalli', fetch: send, limits = LIMITS }: TillParts = {}) {
    this.limits = limits;
    this.database = new Database(name);
    this.store = new TillStore(this.database);
    this.book = new Book(this.store, limits);
    const exchange = new Exchange({
      store: this.store,
      fetch: send ?? ((...a) => fetch(...a)),
      onStored: () => {
        this.tellTabs();
        return this.reread();
      },
      onRefused: (token) => (this.refusedToken = token),
    });
    this.syncer = new Syncer({
      round: async (limit, signal) => {
        // a tab that was killed in the middle told nobody what it wrote
        await this.reread();
        await alone(`${name}-sync`, signal, () => exchange.round(limit, signal));
      },
      onStatus: (status) => this.became(status),
    });
    this.tabs = new BroadcastChannel(name);
    this.tabs.addEventListener('message', () => void this.follow().catch(() => {})); // the next message or sync reads again
    this.view = this.look();
  }

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Reads the disk and starts to sync. Calling it again is fine; after a failure it tries again. */
  readonly start = (): Promise<void> => {
    this.started ??= this.begin().catch((e: unknown) => {
      this.started = null;
      this.problem = e instanceof Error ? e.message : String(e);
      this.publish();
      throw e;
    });
    return this.started;
  };

  private async begin(): Promise<void> {
    await this.book.refresh();
    this.ready = true;
    this.problem = null;
    this.publish();
    globalThis.addEventListener?.('online', this.online);
    globalThis.document?.addEventListener('visibilitychange', this.shown);
    void this.syncer.start();
    void this.askToPersist();
  }

  async stop(): Promise<void> {
    globalThis.removeEventListener?.('online', this.online);
    globalThis.document?.removeEventListener('visibilitychange', this.shown);
    this.syncer.stop();
    this.tabs.close();
    await this.database.close();
  }

  /**
   * Writes what happened and shows it. It resolves when it is on disk, with the event as written: an invoice's
   * real number is in there. It rejects with a `TillError`, whose message can be shown, when nothing was written.
   */
  readonly record = async <B extends Recordable>(body: B): Promise<Written<B>> => {
    const { branchId, by } = await this.who();
    const own = await this.store.append(branchId, by, body);
    this.wrote(own);
    return own.event as Written<B>;
  };

  /** The same for things that belong together: all of them are written, or none. */
  readonly recordAll = async (bodies: readonly Recordable[]): Promise<ShopEvent[]> => {
    const { branchId, by } = await this.who();
    const own = await this.store.appendAll(branchId, by, bodies);
    this.wrote(...own);
    return own.map((x) => x.event);
  };

  /** Takes back what `view.undoable` shows. False when something newer has happened, in another tab for example. */
  readonly undo = async (): Promise<boolean> => {
    const target = this.view.undoable;
    const { branchId, by } = await this.who();
    const own = target && (await this.store.undo(branchId, by, target.id, this.limits.keep));
    if (own) this.wrote(own);
    return own !== null;
  };

  readonly signIn = async (userId: string, pin: string): Promise<boolean> => {
    const { people, device } = this.view;
    const person = people.find((x) => x.id === userId);
    if (!device || !person || !(await checkPin(pin, person))) return false;
    this.signedIn = { person, branchId: device.branchId };
    this.publish();
    return this.view.user !== null;
  };

  readonly signOut = (): void => {
    this.signedIn = null;
    this.publish();
  };

  /** Makes this browser a till, or gives a stopped one its new token. */
  readonly enroll = async (device: Device): Promise<void> => {
    await this.start();
    await this.store.enroll(device).catch((e: unknown) => {
      throw this.waysOut(e);
    });
    this.tellTabs();
    await this.follow();
    void this.syncer.now();
  };

  /** A stopped token cannot send what waits, so "connect to the internet" would not help. */
  private waysOut(e: unknown): unknown {
    const stuck = e instanceof TillError && e.code === 'unsent' && this.refusedToken !== null;
    return stuck
      ? new TillError('unsent_refused', { branch: this.book.directory.branch?.name ?? 'المحل القديم' })
      : e;
  }

  /** For a "try now" button. Resolves when the try is over, whatever came of it. */
  readonly syncNow = (): Promise<void> => this.syncer.now();

  private readonly online = () => void this.syncer.reconnect();
  private readonly shown = () => {
    if (document.visibilityState === 'visible') void this.syncer.now();
  };

  private async who(): Promise<{ branchId: string; by: string }> {
    await this.start();
    if (!this.book.device) throw new TillError('no_device');
    if (!this.view.user) throw new TillError('no_user');
    return { branchId: this.book.device.branchId, by: this.view.user.id };
  }

  private wrote(...own: Parameters<Book['add']>): void {
    this.book.add(...own);
    this.publish();
    this.tellTabs();
    this.syncer.poke();
  }

  private async reread(): Promise<void> {
    await this.book.refresh();
    this.publish();
  }

  /** The disk changed under this tab. A new token means that a refused till may try again. */
  private async follow(): Promise<void> {
    await this.reread();
    if (this.refusedToken === null || this.book.device?.token === this.refusedToken) return;
    this.refusedToken = null;
    this.became('connecting');
    void this.syncer.start();
  }

  private became(status: SyncStatus): void {
    this.status = status;
    this.publish();
    // the new token may have come while the old one was being refused
    if (status === 'refused') void this.follow().catch(() => {});
  }

  private async askToPersist(): Promise<void> {
    this.persistent = (await navigator.storage?.persist?.().catch(() => false)) ?? false;
    this.publish();
  }

  private tellTabs(): void {
    // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a channel has none, unlike a window
    this.tabs.postMessage('changed');
  }

  private publish(): void {
    // a person belongs to a branch: a till that moved asks again who is there
    if (this.signedIn?.branchId !== this.book.device?.branchId) this.signedIn = null;
    this.followPerson();
    this.view = this.look();
    for (const listener of this.listeners) listener();
  }

  /** The owner made a manager a cashier in the portal: what is hidden from a cashier goes away now, not tomorrow. */
  private followPerson(): void {
    const { signedIn } = this;
    const now = this.book.directory.people.find((p) => p.id === signedIn?.person.id);
    if (signedIn && now) this.signedIn = { ...signedIn, person: now };
  }

  private look(): TillView {
    const { device, directory, own, state, aside } = this.book;
    return {
      ready: this.ready,
      problem: this.problem,
      device: device && withoutToken(device),
      branch: directory.branch,
      subscription: directory.subscription,
      people: directory.people,
      user: this.signedIn?.person ?? null,
      state,
      undoable: this.book.undoable(),
      connection: {
        status: device ? this.status : 'connecting',
        pending: own.filter((x) => !x.accepted).length,
        lastSyncAt: directory.syncedAt,
      },
      rejected: aside,
      persistent: this.persistent,
    };
  }
}
