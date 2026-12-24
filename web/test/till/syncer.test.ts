import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../src/data/errors.ts';
import { EVERY, Syncer, batchLimit, retryWait, type SyncStatus } from '../../src/data/syncer.ts';

let fail: Error | null = null;
let rounds: number[] = [];
let statuses: SyncStatus[] = [];
let syncer: Syncer;
beforeEach(() => {
  vi.useFakeTimers();
  vi.spyOn(Math, 'random').mockReturnValue(1);
  fail = null;
  rounds = [];
  statuses = [];
  syncer = new Syncer({
    round: async (limit) => {
      rounds.push(limit);
      if (fail) throw fail;
    },
    onStatus: (s) => statuses.push(s),
  });
});
afterEach(() => {
  syncer.stop();
  vi.useRealTimers();
  vi.restoreAllMocks();
});
const cut = new ApiError(0, 'no_answer', '');
/** How long after each try the next one came. */
async function waits(n: number): Promise<number[]> {
  const found: number[] = [];
  for (let i = 0; i < n; i++) {
    const [before, start] = [rounds.length, Date.now()];
    while (rounds.length === before) await vi.advanceTimersByTimeAsync(500);
    found.push(Date.now() - start);
  }
  return found;
}

describe('waiting', () => {
  it('grows from a second to a minute after failures, and is half chance', async () => {
    fail = cut;
    await syncer.start();
    expect(await waits(8)).toEqual([1000, 2000, 4000, 8000, 16000, 32000, 60000, 60000]);
    expect([retryWait(9, 0), retryWait(9, 0.5), retryWait(1, 0)]).toEqual([30000, 45000, 500]);
  });
  it('asks for less on a line that fails, and for all again when it works', async () => {
    fail = cut;
    await syncer.start();
    await waits(6);
    fail = null;
    await waits(2);
    expect(rounds).toEqual([500, 250, 125, 62, 31, 25, 25, 25, 500]);
    expect(batchLimit(1000)).toBe(25);
  });
  it('waits as long as the server asks', async () => {
    fail = new ApiError(429, 'too_many', '', 90);
    await syncer.start();
    expect(await waits(1)).toEqual([90_000]);
  });
  it('asks what others did every few seconds', async () => {
    await syncer.start();
    expect(await waits(2)).toEqual([EVERY, EVERY]);
    expect(statuses).toEqual(['online', 'online', 'online']);
  });
});

describe('going at once', () => {
  it('goes when the network is back or the page is shown, whatever the wait', async () => {
    fail = cut;
    await syncer.start();
    await waits(7);
    await syncer.reconnect();
    await syncer.now();
    expect(rounds).toHaveLength(10);
  });
  it('sends a sale at once, but not in the middle of a wait', async () => {
    await syncer.start();
    syncer.poke();
    expect(rounds).toHaveLength(2);
    fail = cut;
    await syncer.now();
    syncer.poke();
    expect(rounds).toHaveLength(3);
  });
  it('gives up a call that hangs since before the network came back', async () => {
    let hang = true;
    const seen: boolean[] = [];
    const hanging = new Syncer({
      round: async (_, signal) => {
        seen.push(hang);
        if (hang)
          await new Promise((_resolve, reject) => {
            signal.addEventListener('abort', () => reject(cut));
          });
      },
      onStatus: (s) => statuses.push(s),
    });
    void hanging.start();
    hang = false;
    await hanging.reconnect();
    expect(seen).toEqual([true, false]);
    expect(statuses.at(-1)).toBe('online');
    hanging.stop();
  });
  it('goes once more after a round when something came during it', async () => {
    const first = syncer.start();
    syncer.poke();
    syncer.poke();
    await first;
    expect(rounds).toHaveLength(2);
  });
});

it('stops for good at 401', async () => {
  fail = new ApiError(401, 'unauthorized', '');
  await syncer.start();
  await vi.advanceTimersByTimeAsync(600_000);
  await syncer.reconnect();
  expect(rounds).toHaveLength(1);
  expect(statuses).toEqual(['refused']);
});
