import { ApiError } from './errors.ts';

export type SyncStatus = 'connecting' | 'online' | 'offline' | 'refused';

/** How often a till that is up to date asks what the others did. */
export const EVERY = 10_000;
const FIRST_WAIT = 1000;
const LONGEST_WAIT = 60_000;
const MOST_EVENTS = 500;
const FEWEST_EVENTS = 25;

/** Doubles up to a minute. Half of it is chance, so tills do not all come back in the same second. */
export const retryWait = (failures: number, chance: number): number =>
  Math.min(LONGEST_WAIT, FIRST_WAIT * 2 ** (failures - 1)) * (0.5 + chance / 2);

/** Fewer events after each failure: on a slow line a full call may never finish in time. */
export const batchLimit = (failures: number): number =>
  Math.max(FEWEST_EVENTS, Math.floor(MOST_EVENTS / 2 ** failures));

export interface SyncerParts {
  /** Sends and pulls until there is nothing more. */
  round: (limit: number, signal: AbortSignal) => Promise<void>;
  onStatus: (status: SyncStatus) => void;
}

/** Decides when to sync, never what. One round at a time. */
export class Syncer {
  private readonly parts: SyncerParts;
  private failures = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private current: { done: Promise<void>; abort: AbortController } | null = null;
  private again = false;
  private stopped = true;

  constructor(parts: SyncerParts) {
    this.parts = parts;
  }

  start(): Promise<void> {
    this.stopped = false;
    return this.now();
  }

  stop(): void {
    this.stopped = true;
    clearTimeout(this.timer);
    this.current?.abort.abort();
  }

  /** There is something to send. After a failure it goes with the next try: sales must not become a flood. */
  poke(): void {
    if (this.stopped || (this.failures > 0 && !this.current)) return;
    void this.now();
  }

  /** The network came back: a call that hangs since before is given up. */
  reconnect(): Promise<void> {
    this.current?.abort.abort();
    return this.now();
  }

  /** Goes at once, or right after the round that is running. Resolves when that is done. */
  async now(): Promise<void> {
    if (this.stopped) return;
    if (this.current) {
      this.again = true;
      return this.current.done;
    }
    clearTimeout(this.timer);
    const abort = new AbortController();
    const done = this.rounds(abort.signal);
    this.current = { done, abort };
    return done;
  }

  private async rounds(signal: AbortSignal): Promise<void> {
    const wait = await this.attempt(signal);
    this.current = null;
    if (this.stopped || wait === null) return;
    const soon = this.again && (this.failures === 0 || signal.aborted);
    this.again = false;
    if (soon) return this.now();
    this.timer = setTimeout(() => void this.now(), wait);
  }

  /** How long to wait for the next one; null to stop. */
  private async attempt(signal: AbortSignal): Promise<number | null> {
    try {
      await this.parts.round(batchLimit(this.failures), signal);
      this.failures = 0;
      this.parts.onStatus('online');
      return EVERY;
    } catch (e) {
      return this.failed(e);
    }
  }

  private failed(e: unknown): number | null {
    if (e instanceof ApiError && e.status === 401) {
      this.failures = 0;
      this.stopped = true;
      this.parts.onStatus('refused');
      return null;
    }
    this.failures++;
    this.parts.onStatus('offline');
    const asked = e instanceof ApiError ? e.retryAfter * 1000 : 0;
    return Math.max(asked, retryWait(this.failures, Math.random()));
  }
}
