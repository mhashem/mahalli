import { expect, it } from 'vitest';
import type { Till } from '../../src/data/till.ts';
import type { Recordable } from '../../src/data/store.ts';
import { fold } from '../../src/domain/state.ts';
import { FakeServer } from './fake-server.ts';
import { OPENED, RANA, breadSaved, saleOf } from './shop.ts';
import { closeTab, newDisk, newTill, onDisk, openTab, slowState } from './tabs.ts';

/** Small, so that every history makes many checkpoints and takes back events that are inside them. */
const LIMITS = { keep: 4, max: 8 };
const TILLS = ['t1', 't2', 't3'];

function dice(seed: number) {
  let x = seed;
  return (n: number) => {
    x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff;
    return (x >>> 8) % n;
  };
}

class Shop {
  readonly server = new FakeServer();
  readonly made: string[] = [];
  private readonly roll: (n: number) => number;
  private readonly disks = TILLS.map(newDisk);
  /** Two tabs on each till. */
  private tabs: Till[][] = [];
  constructor(seed: number) {
    this.roll = dice(seed);
    this.server.enroll('t1');
    this.server.add(OPENED);
    this.server.pageDown = 3;
    this.server.bad = (e) => e.type === 'spent';
  }

  async open(): Promise<void> {
    for (const [i, token] of TILLS.entries()) {
      const disk = this.disks[i]!;
      const first = await newTill(this.server, { token, disk, limits: LIMITS });
      this.tabs.push([first, await this.openAgain(disk)]);
    }
    this.server.down = true;
  }

  private async openAgain(disk: string): Promise<Till> {
    const till = await openTab(this.server, disk, LIMITS);
    await till.signIn(RANA.id, '1234');
    return till;
  }

  private body(): Recordable {
    const all: (() => Recordable)[] = [
      () => saleOf(1 + this.roll(3)),
      () => ({ type: 'stockCounted', itemId: 'bread', qty: this.roll(50) }),
      () => ({ type: 'stockReceived', itemId: 'bread', qty: this.roll(9) }),
      () => ({ ...breadSaved, item: { ...breadSaved.item, price: this.roll(200) } }),
      () => ({ type: 'spent', kind: 'x', amount: this.roll(500) }), // the server refuses these
      () => ({ type: 'supplierPaid', name: 'الفرن', amount: this.roll(500) }),
      () => ({ type: 'cashTaken', tookU: this.roll(500), tookL: 1000, note: '', rate: 89500 }),
      () => ({ type: 'shiftClosed', countedU: this.roll(9000), countedL: 0 }),
    ];
    return all[this.roll(all.length)]!();
  }

  async step(): Promise<void> {
    const at = this.roll(TILLS.length);
    const pair = this.tabs[at]!;
    const tab = this.roll(2);
    const till = pair[tab]!;
    const what = this.roll(13);
    if (what < 6) this.made.push((await till.record(this.body())).id);
    else if (what < 8) await till.undo();
    else if (what < 11) await this.sync(till);
    else if (what < 12) this.restore();
    else {
      await closeTab(till);
      pair[tab] = await this.openAgain(this.disks[at]!);
    }
  }

  /** Now and then the server loses its newest events. */
  private restore(): void {
    if (this.roll(3) === 0) this.server.restore(Math.max(1, this.server.events().length - this.roll(15)));
  }

  private async sync(till: Till): Promise<void> {
    this.server.down = false;
    if (this.roll(3) === 0) this.server.loseAnswers = 1;
    await till.syncNow();
    this.server.down = true;
    this.server.loseAnswers = 0;
  }

  /** Every tab shows what is on its disk, added up the slow way. */
  async check(): Promise<void> {
    for (const [i, pair] of this.tabs.entries()) {
      const truth = slowState(await onDisk(this.disks[i]!));
      for (const till of pair) {
        await till.syncNow(); // the network is cut; but a tab closed in the middle may have told nobody
        expect(till.view.state).toEqual(truth);
      }
    }
  }

  async finish(): Promise<void> {
    this.server.down = false;
    for (const pair of [...this.tabs, ...this.tabs]) for (const till of pair) await till.syncNow();
    const states = this.tabs.flat().map((t) => t.view.state);
    for (const s of states) expect(s).toEqual(fold(this.server.events()));
    const aside = this.tabs.flatMap(([t]) => t!.view.rejected.map((x) => x.event.id));
    const stored = this.server.events().map((e) => e.id);
    expect(new Set([...stored, ...aside]).size).toBe(stored.length + aside.length);
    expect(this.made.filter((id) => !stored.includes(id) && !aside.includes(id))).toEqual([]);
  }
}

it.each(Array.from({ length: 12 }, (_, i) => i + 1))(
  'loses nothing, doubles nothing and adds up right in random history %i',
  async (seed) => {
    const shop = new Shop(seed);
    await shop.open();
    for (let i = 0; i < 90; i++) {
      await shop.step();
      if (i % 5 === 0) await shop.check();
    }
    await shop.finish();
  },
  30_000,
);
