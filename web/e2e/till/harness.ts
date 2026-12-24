import type { ShopEvent } from '../../src/domain/events.ts';
import { Database } from '../../src/data/database.ts';
import { watchVersion } from '../../src/data/new-version.ts';
import { TillStore, type Device } from '../../src/data/store.ts';
import { Till } from '../../src/data/till.ts';
import { RANA, saleOf } from '../../test/till/shop.ts';

/** The data layer in a real browser, without screens. The specs call it through `window.shop`. */
const till = new Till();
const device: Device = { id: 'd1', name: 'كاشير', number: 1, branchId: 'b1', token: 't1' };
const sale = (id: string, no: number): ShopEvent => ({ ...saleOf(1, id), id, no, at: no, by: RANA.id });

/** Puts a long history on disk through the same door as the sync. */
async function seed(count: number): Promise<void> {
  const store = new TillStore(new Database('mahalli'));
  await store.enroll(device);
  const directory = { people: [RANA], branch: { name: 'محل' }, subscription: { status: 'active' } };
  for (let from = 0; from < count; from += 5000) {
    const batch = await store.batch(1);
    const events = Array.from({ length: 5000 }, (_, i) => ({
      seq: from + i + 1,
      mark: `m${from + i + 1}`,
      event: sale(crypto.randomUUID(), from + i),
    }));
    if (batch) await store.take(batch, { accepted: [], rejected: [], more: false, events, ...directory });
  }
}

const shop = {
  till,
  seed,
  sell: () => till.record(saleOf(1, crypto.randomUUID())),
  async begin(): Promise<void> {
    await till.start();
    if (!till.view.device) await till.enroll(device);
    while (!till.view.people.length) await till.syncNow();
    await till.signIn(RANA.id, '1234');
  },
  newVersion: null as (() => void) | null,
  watch: () => watchVersion((move) => (shop.newVersion = move)),
};
export type Shop = typeof shop;
Object.assign(window, { shop });
