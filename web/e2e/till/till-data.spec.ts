import { expect } from '@playwright/test';
import { OPENED } from '../../test/till/shop.ts';
import { openTill, test, visit } from './site.ts';

const all = (times: number[]) => times.map((t) => t.toFixed(1)).join(', ');
const middle = (times: number[]) => times.toSorted((a, b) => a - b)[Math.floor(times.length / 2)]!;

test('a page killed right after a sale loses nothing that was confirmed', async ({ page, context, site }) => {
  await openTill(page, site);
  await context.setOffline(true);
  const confirmed: string[] = [];
  await page.exposeFunction('confirmed', (id: string) => void confirmed.push(id));
  const crashed = page.waitForEvent('crash');
  await page.evaluate(() => {
    const { confirmed: tell } = window as unknown as { confirmed: (id: string) => void };
    const go = async () => {
      for (;;) tell((await window.shop.sell()).id);
    };
    void go();
  });
  await expect.poll(() => confirmed.length).toBeGreaterThan(20);
  await page.goto('chrome://crash').catch(() => {});
  await crashed;
  await page.close();
  await context.setOffline(false);

  const next = await context.newPage();
  await openTill(next, site);
  const ids = await next.evaluate(() => window.shop.till.view.state.sales.map((x) => x.id));
  expect(ids).toEqual(expect.arrayContaining(confirmed));
  await expect.poll(() => next.evaluate(() => window.shop.till.view.connection.pending)).toBe(0);
  expect(site.server.events().map((x) => x.id)).toEqual(ids);
});

test('two tabs of one till give each number once and send each sale once', async ({ context, site }) => {
  const tabs = [await context.newPage(), await context.newPage()];
  for (const tab of tabs) await openTill(tab, site);
  await Promise.all(
    tabs.map((tab) =>
      tab.evaluate(async () => {
        for (let i = 0; i < 40; i++) await window.shop.sell();
        await window.shop.till.syncNow();
      }),
    ),
  );
  await expect.poll(() => site.server.events().length).toBe(80);
  const numbers = site.server.events().map((x) => (x.type === 'sold' ? x.no : 0));
  expect(numbers).toEqual(Array.from({ length: 80 }, (_, i) => 1_001_001 + i));
  expect(new Set(site.server.branch().sent.values())).toEqual(new Set([1]));
  const states = () => Promise.all(tabs.map((t) => t.evaluate(() => window.shop.till.view.state)));
  await expect.poll(async () => (await states()).map((s) => s.sales.length)).toEqual([80, 80]);
  const [one, two] = await states();
  expect(one).toEqual(two);
});

test('sells with the network cut and sends as soon as it is back', async ({ page, context, site }) => {
  await openTill(page, site);
  await context.setOffline(true);
  await page.evaluate(async () => {
    for (let i = 0; i < 5; i++) await window.shop.sell();
  });
  await expect
    .poll(() => page.evaluate(() => window.shop.till.view.connection))
    .toMatchObject({ status: 'offline', pending: 5 });
  // let the waits grow, so that only `online` can explain a quick send
  await page.waitForTimeout(4000);
  await context.setOffline(false);
  await expect.poll(() => site.server.events().length, { timeout: 1000 }).toBe(5);
});

test('a full disk refuses the sale with a clear message and keeps the others', async ({ page, site }) => {
  await visit(page, site);
  const chrome = await page.context().newCDPSession(page);
  const origin = new URL(site.url).origin;
  // room for some sales; set before the first write, because the browser looks at the room only now and then
  await chrome.send('Storage.overrideQuotaForOrigin', { origin, quotaSize: 200_000 });
  await page.evaluate(() => window.shop.begin());
  const { sold, said } = await page.evaluate(async () => {
    for (let n = 0; ; n++) {
      const refusal = await window.shop.sell().then(
        () => null,
        (e: Error) => e.message,
      );
      if (refusal) return { sold: n, said: refusal };
    }
  });
  expect(said).toContain('الجهاز مليان');
  expect(sold).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.shop.till.view.state.sales.length)).toBe(sold);
  await chrome.send('Storage.overrideQuotaForOrigin', { origin });
  await expect
    .poll(() =>
      page.evaluate(() =>
        window.shop.sell().then(
          (e) => (e.type === 'sold' ? e.no : 0),
          () => 0,
        ),
      ),
    )
    .toBe(1_001_001 + sold);
  await page.evaluate(() => window.shop.till.syncNow());
  expect(site.server.events()).toHaveLength(sold + 1);
});

test('100,000 events: ready in 1.5 s, a sale in 30 ms', async ({ page, site }) => {
  test.setTimeout(120_000);
  await visit(page, site);
  for (let i = 0; i < 100_000; i++) site.server.add(OPENED);
  site.server.branch().log.forEach((x) => (x.mark = `m${x.seq}`)); // the server is as far as the till: they sync meanwhile
  await page.evaluate(() => window.shop.seed(100_000));
  await page.evaluate(() => window.shop.till.start()); // makes the checkpoint
  await expect
    .poll(() =>
      page.evaluate(async () => {
        const open = indexedDB.open('mahalli');
        await new Promise((done) => (open.onsuccess = done));
        const count = open.result.transaction('checkpoint').objectStore('checkpoint').count();
        await new Promise((done) => (count.onsuccess = done));
        open.result.close();
        return count.result;
      }),
    )
    .toBe(1);

  const starts: number[] = [];
  for (let i = 0; i < 3; i++) {
    await visit(page, site);
    starts.push(
      await page.evaluate(async () => {
        const from = performance.now();
        await window.shop.till.start();
        return performance.now() - from;
      }),
    );
  }
  expect(await page.evaluate(() => window.shop.till.view.state.sales.length)).toBe(100_000);
  await page.evaluate(() => window.shop.begin());
  const sellThirty = () =>
    page.evaluate(async () => {
      const times: number[] = [];
      for (let i = 0; i < 30; i++) {
        const from = performance.now();
        await window.shop.sell();
        times.push(performance.now() - from);
      }
      return times;
    });
  const sales = [middle(await sellThirty()), middle(await sellThirty()), middle(await sellThirty())];
  // other programs on the machine only ever add time, so the best of three is nearest to what the code costs
  const [ready, sale] = [Math.min(...starts), Math.min(...sales)];
  const report = `ready ${all(starts)} ms; a sale ${all(sales)} ms`;
  test.info().annotations.push({ type: 'measured', description: report });
  expect(ready, report).toBeLessThan(1500);
  expect(sale, report).toBeLessThan(30);
});

test('a new version waits until it is asked for, and reloads only that tab', async ({ context, site }) => {
  const tabs = [await context.newPage(), await context.newPage()];
  for (const tab of tabs) {
    await visit(tab, site);
    await tab.evaluate(() => window.shop.watch());
    await tab.evaluate(() => navigator.serviceWorker.ready.then(() => {}));
    await tab.evaluate(() => Object.assign(window, { sameVisit: true }));
  }
  const sameVisit = () => Promise.all(tabs.map((t) => t.evaluate(() => 'sameVisit' in window)));
  const offered = () => Promise.all(tabs.map((t) => t.evaluate(() => window.shop.newVersion !== null)));
  expect(await offered()).toEqual([false, false]);
  site.worker = 2;
  await tabs[0]!.evaluate(async () => {
    await (await navigator.serviceWorker.getRegistration('/'))?.update();
  });
  await expect.poll(offered).toEqual([true, true]);
  expect(await sameVisit()).toEqual([true, true]);
  await tabs[0]!.evaluate(() => window.shop.newVersion?.());
  await expect.poll(sameVisit).toEqual([false, true]);
});

test('the built service worker waits to be told', async ({ request }) => {
  expect(await (await request.get('/sw.js')).text()).toContain('SKIP_WAITING');
});
