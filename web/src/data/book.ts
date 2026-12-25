import type { ShopEvent } from '../domain/events.ts';
import { extend, lastUndoable, type State } from '../domain/state.ts';
import {
  buriedIn,
  compact,
  emptyBase,
  stateOf,
  tipOf,
  type Base,
  type Checkpoint,
  type Limits,
  type Own,
} from './ledger.ts';
import {
  NO_DIRECTORY,
  type Device,
  type Directory,
  type Rejected,
  type Snapshot,
  type TillStore,
} from './store.ts';

const NOTHING_UNDONE: ReadonlySet<string> = new Set();

/** The till's state in this tab's memory. The disk is the truth; this follows it. */
export class Book {
  device: Device | null = null;
  directory: Directory = NO_DIRECTORY;
  aside: Rejected[] = [];
  own: Own[] = [];
  state: State = emptyBase(0).checkpoint.state;
  private last: ShopEvent | null = null;
  /** The number of this device's newest event when the disk was last read. */
  private seen = 0;
  private base: Base | null = null;
  private running: Promise<void> | null = null;
  private waiting: Promise<void> | null = null;
  private readonly store: TillStore;
  private readonly limits: Limits;

  constructor(store: TillStore, limits: Limits) {
    this.store = store;
    this.limits = limits;
  }

  /** Reads what is new on disk. Calls that come while one is running share the next one. */
  refresh(): Promise<void> {
    if (!this.running) {
      this.running = this.reload().finally(() => (this.running = null));
      return this.running;
    }
    const again = () => {
      this.waiting = null;
      return this.refresh();
    };
    this.waiting ??= this.running.then(again, again);
    return this.waiting;
  }

  /** Events this tab has just written. They show at once, also while a refresh is running. */
  add(...written: Own[]): void {
    const fresh = written.filter((x) => x.n > this.seen); // a refresh may have found them on disk already
    const events = fresh.map((x) => x.event);
    this.own = [...this.own, ...fresh];
    this.last = events.at(-1) ?? this.last;
    this.state = events.some((e) => e.type === 'undone')
      ? this.sum()
      : extend(this.state, events, NOTHING_UNDONE);
  }

  /** The one thing that may be taken back now. */
  undoable(): ShopEvent | null {
    const last = this.last && lastUndoable([this.last]);
    if (!last || !this.base) return null;
    const until = tipOf(this.base) - this.limits.keep;
    const isIt = (x: { event: ShopEvent }) => x.event.id === last.id;
    return this.own.some(isIt) || this.base.tail.some((x) => x.seq > until && isIt(x)) ? last : null;
  }

  private sum = () => (this.base ? stateOf(this.base, this.own) : this.state);

  private async reload(): Promise<void> {
    const before = this.base ?? (await this.stored());
    const { snapshot, base } = await this.catchUp(before);
    const same = base === this.base;
    this.base = compact(base, snapshot.own, this.limits);
    this.show(snapshot, same);
    if (this.base.checkpoint !== before.checkpoint) this.keep(this.base.checkpoint);
  }

  private async stored(): Promise<Base> {
    const checkpoint = await this.store.checkpoint();
    return checkpoint ? { checkpoint, tail: [] } : emptyBase(0);
  }

  private async catchUp(old: Base): Promise<{ snapshot: Snapshot; base: Base }> {
    const snapshot = await this.store.snapshot(tipOf(old));
    const base = snapshot.log.length ? { ...old, tail: [...old.tail, ...snapshot.log] } : old;
    if (snapshot.era === old.checkpoint.era) {
      const buried = buriedIn(base);
      if (!buried.length || !(await this.store.hasStored(buried))) return { snapshot, base };
    }
    // another log, or something old was taken back: add up again from the first event
    const whole = await this.store.snapshot(0);
    return { snapshot: whole, base: { ...emptyBase(whole.era), tail: whole.log } };
  }

  /** No waiting in here: what this tab wrote after the snapshot was read is still in `own` and stays. */
  private show({ device, head, directory, own, aside }: Snapshot, sameBase: boolean): void {
    // numbers never go down on one disk: if they did, it was emptied, and what this tab holds is of the old one
    const newer = head.n < this.seen ? [] : this.own.filter((x) => x.n > head.n);
    this.device = device;
    this.directory = directory;
    this.aside = aside;
    const now = [...own, ...newer];
    const same = sameBase && now.length === this.own.length && now.every((x, i) => x.n === this.own[i]?.n);
    this.own = now;
    this.last = newer.at(-1)?.event ?? head.last;
    this.seen = head.n;
    if (!same) this.state = this.sum(); // the same object as long as nothing happened: screens need not draw again
  }

  /** Only saves work at the next start, so a disk that has no room for it is no problem. */
  private keep(checkpoint: Checkpoint): void {
    if (!checkpoint.seq) return;
    const save = () => void this.store.saveCheckpoint(checkpoint).catch(() => {});
    if (typeof requestIdleCallback === 'function') requestIdleCallback(save, { timeout: 5000 });
    else setTimeout(save);
  }
}
