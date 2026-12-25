import { IDBObjectStore } from 'fake-indexeddb';
import { describe, expect, it, vi } from 'vitest';
import { FakeServer } from './fake-server.ts';
import { OPENED, RANA, breadSaved, saleOf } from './shop.ts';
import { closeTab, newDisk, newTill, onDisk, openTab } from './tabs.ts';

describe('recording', () => {
  it('has the event on disk when it resolves, also with the network cut', async () => {
    const server = new FakeServer();
    const disk = newDisk();
    const till = await newTill(server, { disk });
    server.down = true;
    const sold = await till.record(saleOf(2));
    expect((await onDisk(disk)).own.map((x) => x.event)).toEqual([sold]);
    expect(till.view.state.sales).toHaveLength(1);
    expect(till.view.connection.pending).toBe(1);
  });

  it('gives the invoice the next number of this till, whatever the screen thought', async () => {
    const till = await newTill(new FakeServer());
    const sold = await Promise.all([1, 2, 3].map(() => till.record(saleOf())));
    expect(sold.map((e) => e.type === 'sold' && e.no)).toEqual([1_001_001, 1_001_002, 1_001_003]);
    expect(till.view.state.sales.map((x) => x.no)).toEqual([1_001_001, 1_001_002, 1_001_003]);
  });

  it('counts its own invoices, whatever other tills gave, with a network and without', async () => {
    const server = new FakeServer();
    const [a, b] = [await newTill(server), await newTill(server, { token: 't2', number: 2 })];
    server.down = true;
    for (const till of [a, b, a]) await till.record(saleOf());
    server.down = false;
    for (const till of [a, b, a]) await till.syncNow();
    const numbers = a.view.state.sales.map((x) => x.no);
    expect(numbers.toSorted((x, y) => x - y)).toEqual([1_001_001, 1_001_002, 2_001_001]);
    expect(await b.record(saleOf())).toMatchObject({ no: 2_001_002 });
  });

  it('goes on in its own series after the numbers from before there was one', async () => {
    const server = new FakeServer();
    const till = await newTill(server, { number: 2 });
    server.add({ ...saleOf(), no: 1003, id: 'old', at: 1, by: RANA.id });
    await till.syncNow();
    expect(await till.record(saleOf())).toMatchObject({ no: 2_001_001 });
  });

  it('after a new number, goes on after the highest of that series in the log', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    await till.record(saleOf());
    server.add({ ...saleOf(), no: 3_001_007, id: 'of3', at: 1, by: RANA.id });
    await till.syncNow();
    server.enroll('t3');
    await till.enroll({ id: 'd3', name: 'كاشير', number: 3, branchId: 'b1', token: 't3' });
    expect(await till.record(saleOf())).toMatchObject({ no: 3_001_008 });
  });

  it('after its old number came back, counts also the sales that were not sent yet', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    server.down = true;
    const numbers: unknown[] = [];
    for (const number of [1, 2, 1]) {
      await till.enroll({ id: `d${number}`, name: 'كاشير', number, branchId: 'b1', token: 't1' });
      numbers.push(await till.record(saleOf()));
    }
    expect(numbers).toMatchObject([{ no: 1_001_001 }, { no: 2_001_001 }, { no: 1_001_002 }]);
  });

  it('refuses a sale that a full disk cannot keep, says so, and works again when there is room', async () => {
    const till = await newTill(new FakeServer());
    await till.record(saleOf());
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(() => {
      throw new DOMException('no room', 'QuotaExceededError');
    });
    await expect(till.record(saleOf())).rejects.toMatchObject({
      code: 'disk_full',
      message: expect.stringContaining('الجهاز مليان') as string,
    });
    expect(till.view.state.sales).toHaveLength(1);
    put.mockRestore();
    expect(await till.record(saleOf())).toMatchObject({ no: 1_001_002 });
  });

  it('asks the browser to keep the data, and says whether it will', async () => {
    const persist = vi.fn(async () => true);
    vi.stubGlobal('navigator', { storage: { persist } });
    const till = await openTab(new FakeServer(), newDisk());
    await expect.poll(() => till.view.persistent).toBe(true);
    expect(persist).toHaveBeenCalledOnce();
    persist.mockResolvedValue(false);
    const refused = await openTab(new FakeServer(), newDisk());
    await expect.poll(() => persist.mock.calls.length).toBe(2);
    expect(refused.view.persistent).toBe(false);
    vi.unstubAllGlobals();
  });

  it('asks for a branch and for a person first', async () => {
    const server = new FakeServer();
    const till = await openTab(server, newDisk());
    expect(till.view).toMatchObject({ ready: true, device: null, connection: { status: 'connecting' } });
    await expect(till.record(saleOf())).rejects.toMatchObject({ code: 'no_device' });
    server.enroll('t1');
    await till.enroll({ id: 'd', name: 'كاشير', number: 1, branchId: 'b1', token: 't1' });
    await expect(till.record(saleOf())).rejects.toMatchObject({ code: 'no_user' });
  });
});

const counted = (qty: number) => ({ type: 'stockCounted', itemId: 'bread', qty }) as const;
describe('recording many things at once', () => {
  it('writes all of them in their order, and they reach the server', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    const events = await till.recordAll([breadSaved, counted(10), counted(12)]);
    expect(events.map((e) => e.type)).toEqual(['itemSaved', 'stockCounted', 'stockCounted']);
    expect(till.view.state.items[0]?.stock).toBe(12);
    expect(till.view.undoable).toEqual(events.at(-1));
    await till.syncNow();
    expect(server.events().map((e) => e.id)).toEqual(events.map((e) => e.id));
  });
  it('writes none of them when the disk is full in the middle', async () => {
    const disk = newDisk();
    const till = await newTill(new FakeServer(), { disk });
    const real = IDBObjectStore.prototype.put;
    let left = 3;
    const put = vi.spyOn(IDBObjectStore.prototype, 'put').mockImplementation(function (
      this: IDBObjectStore,
      ...a
    ) {
      if (left-- <= 0) throw new DOMException('no room', 'QuotaExceededError');
      return real.apply(this, a);
    });
    await expect(till.recordAll([breadSaved, counted(1), counted(2)])).rejects.toMatchObject({
      code: 'disk_full',
    });
    put.mockRestore();
    expect((await onDisk(disk)).own).toEqual([]);
    expect(till.view.state.items).toEqual([]);
  });
});

describe('people', () => {
  it('checks the PIN on the device, with the network cut', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    till.signOut();
    server.down = true;
    expect(await till.signIn(RANA.id, '4321')).toBe(false);
    expect(till.view.user).toBeNull();
    expect(await till.signIn(RANA.id, '١٢٣٤')).toBe(true);
    till.signOut();
    expect(await till.signIn(RANA.id, '1234')).toBe(true);
    expect(till.view.user?.name).toBe('رنا');
    expect(await till.record(saleOf())).toMatchObject({ by: RANA.id });
  });

  it('gives the person who works the role that the owner gave them meanwhile, and lets them go on', async () => {
    const server = new FakeServer();
    server.people = [{ ...RANA, role: 'manager' }];
    const till = await newTill(server);
    expect(till.view.user?.role).toBe('manager');
    server.people = [RANA];
    await till.syncNow();
    expect(till.view.user?.role).toBe('cashier');
    server.people = [];
    await till.syncNow();
    expect(await till.record(saleOf())).toMatchObject({ by: RANA.id });
  });

  it('knows people, branch and subscription after a start without network, and never shows the token', async () => {
    const server = new FakeServer();
    server.subscription = 'late';
    const disk = newDisk();
    await closeTab(await newTill(server, { disk }));
    server.down = true;
    const { view } = await openTab(server, disk);
    expect(view).toMatchObject({
      people: [RANA],
      branch: { name: 'محل التجربة' },
      subscription: { status: 'late' },
      device: { branchId: 'b1', number: 1 },
    });
    expect(view.connection.lastSyncAt).toBeGreaterThan(0);
    expect(JSON.stringify(view)).not.toContain('token');
  });
});

describe('taking back', () => {
  it('takes back the last thing once, also when it was sent already', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    server.add(OPENED);
    await till.record(breadSaved);
    await till.record({ type: 'stockCounted', itemId: 'bread', qty: 10 });
    const sold = await till.record(saleOf(3));
    await till.syncNow();
    expect(till.view.undoable).toEqual(sold);
    expect(await Promise.all([till.undo(), till.undo()])).toEqual([true, false]); // a double tap
    expect(till.view.state.items[0]?.stock).toBe(10);
    expect(till.view.undoable).toBeNull();
    expect(await till.undo()).toBe(false);
    expect(await till.record(saleOf())).toMatchObject({ no: 1_001_002 });
  });

  it('never takes back something newer than what the person saw', async () => {
    const server = new FakeServer();
    const disk = newDisk();
    const here = await newTill(server, { disk });
    await here.record(saleOf(1, 'seen'));
    const there = await openTab(server, disk);
    await there.signIn(RANA.id, '1234');
    const both = Promise.all([there.record(saleOf(1, 'newer')), here.undo()]);
    expect((await both)[1]).toBe(false);
    expect((await onDisk(disk)).own.map((x) => x.event.type)).not.toContain('undone');
  });

  it('offers only what is near the end', async () => {
    const server = new FakeServer();
    const till = await newTill(server, { limits: { keep: 3, max: 6 } });
    await till.record(saleOf());
    await till.syncNow();
    server.add({ ...OPENED, id: 'x1' });
    server.add({ ...OPENED, id: 'x2' });
    await till.syncNow();
    expect(till.view.undoable).not.toBeNull();
    server.add({ ...OPENED, id: 'x3' });
    await till.syncNow();
    expect(till.view.undoable).toBeNull();
  });
});

describe('moving a till', () => {
  const other = { id: 'd2', name: 'كاشير', number: 1, branchId: 'b2', token: 't2' };
  it('does not leave a branch while sales wait, and starts clean in the new one after', async () => {
    const server = new FakeServer();
    server.enroll('t2', 'b2');
    const till = await newTill(server);
    server.down = true;
    await till.record(saleOf());
    await expect(till.enroll(other)).rejects.toMatchObject({ code: 'unsent' });
    server.down = false;
    await till.syncNow();
    await till.enroll(other);
    await till.syncNow();
    expect(till.view.state.sales).toEqual([]);
    await till.signIn(RANA.id, '1234');
    expect(await till.record(saleOf())).toMatchObject({ no: 1_001_001 });
    await till.syncNow();
    expect([server.events('b1').length, server.events('b2').length]).toEqual([1, 1]);
  });

  it('drops an answer for the old branch that comes after the move', async () => {
    const server = new FakeServer();
    server.enroll('t2', 'b2');
    const till = await newTill(server);
    server.add(OPENED);
    const slow = server.pause();
    const syncing = till.syncNow();
    await slow.arrived;
    await till.enroll(other);
    slow.goOn();
    await syncing;
    await till.syncNow();
    expect(till.view.state.shop).toBeNull();
    expect(till.view.device?.branchId).toBe('b2');
  });

  it('misses nothing when an answer from before comes after it left and came back', async () => {
    const server = new FakeServer();
    server.enroll('t2', 'b2');
    const till = await newTill(server);
    server.add(OPENED);
    await till.syncNow();
    server.add({ ...OPENED, id: 'later', type: 'rateSet', rate: 90000 });
    const slow = server.pause();
    const syncing = till.syncNow();
    await slow.arrived;
    await till.enroll(other);
    await till.enroll({ ...other, branchId: 'b1', token: 't1' });
    slow.goOn();
    await syncing;
    await till.syncNow();
    expect(till.view.state).toMatchObject({ shop: 'محل', rate: 90000 });
  });

  it('signs out in every tab, because the person belongs to the old branch', async () => {
    const server = new FakeServer();
    server.enroll('t2', 'b2');
    const disk = newDisk();
    const here = await newTill(server, { disk });
    const there = await openTab(server, disk);
    await there.signIn(RANA.id, '1234');
    await here.enroll({ ...other, branchId: 'b1' }); // the same branch changes nothing
    expect(here.view.user).toEqual(RANA);
    await here.enroll(other);
    expect(here.view.user).toBeNull();
    await expect.poll(() => there.view.user).toBeNull();
    await expect(there.record(saleOf())).rejects.toMatchObject({ code: 'no_user' });
  });

  it('says to enroll for the old branch first when its token was stopped and sales wait', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    server.tokens.clear();
    server.enroll('t2', 'b2');
    await till.record(saleOf());
    await till.syncNow();
    expect(till.view.connection.status).toBe('refused');
    await expect(till.enroll(other)).rejects.toMatchObject({
      code: 'unsent_refused',
      message: expect.stringContaining('«محل التجربة»') as string,
    });
    server.enroll('t3');
    await till.enroll({ ...other, id: 'd3', branchId: 'b1', token: 't3' });
    await expect.poll(() => till.view.connection.pending).toBe(0);
    await till.enroll(other);
    expect(till.view.device?.branchId).toBe('b2');
  });

  it('can still take back its last sale after it was enrolled again for the same branch', async () => {
    const server = new FakeServer();
    const till = await newTill(server);
    await till.record(saleOf());
    await till.syncNow();
    server.tokens.clear();
    server.enroll('t3');
    await till.enroll({ ...other, id: 'd3', branchId: 'b1', token: 't3' });
    expect(await till.undo()).toBe(true);
    await till.syncNow();
    expect(till.view).toMatchObject({ rejected: [], state: { sales: [] }, connection: { pending: 0 } });
  });
});
