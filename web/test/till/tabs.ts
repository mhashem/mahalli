import 'fake-indexeddb/auto';
import { afterEach } from 'vitest';
import { fold, type State } from '../../src/domain/state.ts';
import { Database } from '../../src/data/database.ts';
import type { Limits } from '../../src/data/ledger.ts';
import { TillStore, type Snapshot } from '../../src/data/store.ts';
import { Till } from '../../src/data/till.ts';
import type { FakeServer } from './fake-server.ts';
import { RANA } from './shop.ts';

const open: Till[] = [];
afterEach(async () => {
  await Promise.all(open.splice(0).map((t) => t.stop()));
});
let made = 0;
export const newDisk = (): string => `disk-${++made}`;

/** A tab on a disk. Two tabs with the same disk are the same till. */
export async function openTab(server: FakeServer, disk: string, limits?: Limits): Promise<Till> {
  const till = new Till({ name: disk, fetch: server.fetch, limits });
  open.push(till);
  await till.start();
  return till;
}
export async function closeTab(till: Till): Promise<void> {
  open.splice(open.indexOf(till), 1);
  await till.stop();
}

/** A new till that is enrolled, has synced once, and where Rana has signed in. */
export async function newTill(
  server: FakeServer,
  {
    token = 't1',
    number = 1,
    branchId = 'b1',
    disk = newDisk(),
    limits = undefined as Limits | undefined,
  } = {},
): Promise<Till> {
  if (!server.people.length) server.people = [RANA];
  server.enroll(token, branchId);
  const till = await openTab(server, disk, limits);
  await till.enroll({ id: `d-${token}`, name: 'كاشير', number, branchId, token });
  await till.syncNow();
  await till.signIn(RANA.id, '1234');
  return till;
}

export async function onDisk(disk: string): Promise<Snapshot> {
  const db = new Database(disk);
  const snapshot = await new TillStore(db).snapshot(0);
  await db.close();
  return snapshot;
}
/** What the architecture says the state is, worked out the slow way. */
export const slowState = ({ log, own }: Snapshot): State => fold([...log, ...own].map((x) => x.event));
