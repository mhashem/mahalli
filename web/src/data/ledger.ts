import { empty, extend, STATE_VERSION, undoneIds, type State } from '../domain/state.ts';
import type { ShopEvent } from '../domain/events.ts';

/** An event the server has put in order. */
export interface Stored {
  seq: number;
  /** Random, given when the server stored it: the same mark means the same log up to here. */
  mark: string;
  event: ShopEvent;
  /** Its place among this device's own events, when it is one: a server that lost it gets it again. */
  n?: number;
}
/** An event of this device that has not come back from the server yet. `n` is its place among them. */
export interface Own {
  n: number;
  event: ShopEvent;
  /** The server has it, but it is still to come down in its place. Until then it counts from here. */
  accepted: boolean;
}

/**
 * The sum of the server's events up to `seq`, so a year of sales is not added up again at every start.
 * `undone` names every taken-back event the server's list knew of when the sum was made: the ones up to
 * `seq` are not in it.
 *
 * It must never hold an event that this device may still take back (or has, without the server knowing yet),
 * because the server can refuse that and then the sum would be wrong. So it stays `KEEP` events behind, and
 * only what is nearer than that can be taken back here.
 */
export interface Checkpoint {
  version: number;
  /** Which log this is the sum of. It changes with the branch, and when the server's log was replaced. */
  era: number;
  seq: number;
  state: State;
  undone: string[];
}
/** What the server has sent: a checkpoint, and the events since. */
export interface Base {
  checkpoint: Checkpoint;
  tail: Stored[];
}
export interface Limits {
  /** How far a new checkpoint stays behind the newest event. */
  keep: number;
  /** How long the tail grows before a new checkpoint is made. */
  max: number;
}
export const LIMITS: Limits = { keep: 500, max: 2000 };

export const emptyBase = (era: number): Base => ({
  checkpoint: { version: STATE_VERSION, era, seq: 0, state: empty(), undone: [] },
  tail: [],
});
export const tipOf = (b: Base): number => b.tail.at(-1)?.seq ?? b.checkpoint.seq;

const events = (list: readonly { event: ShopEvent }[]): ShopEvent[] => list.map((x) => x.event);

/** The state on this till: the server's events in their order, then this device's own that are still to come. */
export function stateOf({ checkpoint, tail }: Base, own: readonly Own[]): State {
  const later = [...events(tail), ...events(own)];
  return extend(checkpoint.state, later, new Set([...checkpoint.undone, ...undoneIds(later)]));
}

/**
 * What the tail takes back that is neither in the tail nor left out of the checkpoint already. If the log has
 * it, it is inside the checkpoint's sum, and the sum has to be made again.
 */
export function buriedIn({ checkpoint, tail }: Base): string[] {
  const targets = undoneIds(events(tail));
  if (!targets.length) return [];
  const known = new Set([...checkpoint.undone, ...tail.map((x) => x.event.id)]);
  return targets.filter((id) => !known.has(id));
}

/** Moves the checkpoint on when the tail has grown long. */
export function compact(base: Base, own: readonly Own[], limits: Limits): Base {
  const { checkpoint, tail } = base;
  if (tail.length <= limits.max) return base;
  const stillOpen = new Set(undoneIds(events(own)));
  const until = tipOf(base) - limits.keep;
  const cut = tail.findIndex((x) => x.seq > until || stillOpen.has(x.event.id));
  const settled = tail.slice(0, cut);
  const last = settled.at(-1);
  if (!last) return base;
  const undone = [...new Set([...checkpoint.undone, ...undoneIds(events(tail))])];
  const state = extend(checkpoint.state, events(settled), new Set(undone));
  return { checkpoint: { ...checkpoint, seq: last.seq, state, undone }, tail: tail.slice(cut) };
}
