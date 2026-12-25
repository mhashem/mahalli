import { call } from './api.ts';
import { ApiError } from './errors.ts';
import type { Stored } from './ledger.ts';
import type { Answer, Batch, TillStore } from './store.ts';

export const VERSION: string = import.meta.env.VITE_VERSION ?? 'dev';
const TIMEOUT = 30_000;

export interface ExchangeParts {
  store: TillStore;
  fetch: typeof fetch;
  /** Something new is on disk. */
  onStored: () => Promise<void>;
  /** The server does not know this token any more. */
  onRefused: (token: string) => void;
}

/** What goes up and what comes down. When it does so is the `Syncer`'s work. */
export class Exchange {
  private readonly parts: ExchangeParts;
  /** The server's new log as far as it came. A cut line goes on from here, and the old one is used until then. */
  private incoming: { era: number; events: Stored[] } = { era: -1, events: [] };

  constructor(parts: ExchangeParts) {
    this.parts = parts;
  }

  /** Sends and pulls until there is nothing more. */
  async round(limit: number, signal: AbortSignal): Promise<void> {
    const { store, onStored } = this.parts;
    const held = new Set<string>();
    let replaced = false;
    let more = true;
    while (more) {
      const batch = await store.batch(limit, held);
      if (!batch) return;
      const answer = await this.send(batch, signal, !replaced);
      if (answer) await store.take(batch, answer);
      else {
        await this.replaceLog(batch, signal);
        replaced = true;
      }
      await onStored();
      for (const id of answer?.retry ?? []) held.add(id);
      more = !answer || (moved(answer) && (answer.more || batch.left > 0));
    }
  }

  /** Null when the server's log is another one now. Twice in one round is a failure like any other. */
  private async send(batch: Batch, signal: AbortSignal, mayChange: boolean): Promise<Answer | null> {
    try {
      return await this.ask(batch, signal);
    } catch (e) {
      if (mayChange && e instanceof ApiError && e.isLogChanged) return null;
      throw e;
    }
  }

  private async replaceLog(batch: Batch, signal: AbortSignal): Promise<void> {
    if (this.incoming.era !== batch.era) this.incoming = { era: batch.era, events: [] };
    const { events } = this.incoming;
    const pending = batch.pending + batch.events.length;
    let answer: Answer;
    do {
      const last = events.at(-1);
      const next = { ...batch, events: [], pending, after: last?.seq ?? 0, afterMark: last?.mark ?? null };
      answer = await this.askForNew(next, signal);
      for (const x of answer.events) events.push(x);
    } while (answer.more && answer.events.length > 0);
    await this.parts.store.replaceLog(batch, { ...answer, events, more: false });
    this.incoming = { era: -1, events: [] };
  }

  /** It may change once more while it comes down. Then the next try begins from the first event. */
  private async askForNew(batch: Batch, signal: AbortSignal): Promise<Answer> {
    try {
      return await this.ask(batch, signal);
    } catch (e) {
      if (e instanceof ApiError && e.isLogChanged) this.incoming = { era: -1, events: [] };
      throw e;
    }
  }

  private async ask(batch: Batch, signal: AbortSignal): Promise<Answer> {
    const { device, after, afterMark, events, pending } = batch;
    const body = { events, after, afterMark, pending, version: VERSION };
    const options = { body, token: device.token, timeout: TIMEOUT, signal, fetch: this.parts.fetch };
    try {
      return keepNewKinds(batch, await call<Answer>('POST', '/sync', options));
    } catch (e) {
      if (e instanceof ApiError && e.isRefusal) this.parts.onRefused(device.token);
      throw e;
    }
  }
}

/**
 * A server that was put back to the release before this app does not know every kind of event. It will again, so they
 * wait instead of being set aside for good, and so does the taking back of one of them. The words are `domain::check`'s.
 */
const TOO_NEW = /^shape: unknown variant/;
function keepNewKinds({ events }: Batch, answer: Answer): Answer {
  const waiting = new Set(answer.rejected.filter((x) => TOO_NEW.test(x.reason)).map((x) => x.id));
  if (waiting.size === 0) return answer;
  for (const e of events) if (e.type === 'undone' && waiting.has(e.eventId)) waiting.add(e.id);
  const rejected = answer.rejected.filter((x) => !waiting.has(x.id));
  return { ...answer, rejected, retry: [...(answer.retry ?? []), ...waiting] };
}

const moved = ({ events, accepted, rejected, retry = [] }: Answer): boolean =>
  events.length + accepted.length + rejected.length + retry.length > 0;
