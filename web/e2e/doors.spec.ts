import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

const LIMIT = 130_000;

/** Opens a page and gives every script it asked for, with its size as sent. */
async function scripts(page: Page, path: string) {
  const all: { url: string; size: number }[] = [];
  const reads: Promise<void>[] = [];
  page.on('response', (r) => {
    if (r.request().resourceType() !== 'script') return;
    reads.push(r.body().then((b) => void all.push({ url: r.url(), size: gzipSync(b).length })));
  });
  await page.goto(path);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await Promise.all(reads);
  return all;
}
const from = (list: { url: string }[], door: string) =>
  list.filter((x) => x.url.includes(`/assets/${door}/`));

test('the till loads no owner or admin code and stays under 130 kB', async ({ page }) => {
  const got = await scripts(page, '/');
  expect(from(got, 'till').length).toBeGreaterThan(0);
  expect([...from(got, 'owner'), ...from(got, 'admin')]).toEqual([]);
  expect(got.reduce((t, x) => t + x.size, 0)).toBeLessThan(LIMIT);
});

for (const door of ['owner', 'admin']) {
  test(`/${door} loads its own code and not the till's`, async ({ page }) => {
    const got = await scripts(page, `/${door}`);
    expect(from(got, door).length).toBeGreaterThan(0);
    expect(from(got, 'till')).toEqual([]);
  });
}

test('the service worker does not bring owner or admin code to a till', async ({ request }) => {
  const worker = await (await request.get('/sw.js')).text();
  expect(worker).toContain('assets/till/');
  expect(worker).not.toMatch(/assets\/(owner|admin)\//);
});

test('owner and admin open with the page of today, not the one the worker keeps', async ({ page }) => {
  // the kept page names chunks that are gone after the next release
  await page.goto('/');
  await page.evaluate(() => navigator.serviceWorker.ready);
  await page.reload();
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true);
  const kept = async (path: string) => (await page.goto(path))?.fromServiceWorker();
  expect(await kept('/stock')).toBe(true);
  for (const path of ['/owner', '/owner/branches', '/admin']) expect(await kept(path)).toBe(false);
});

test('the gallery is not in what we ship', () => {
  const files = readdirSync('dist', { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.js'));
  expect(files.length).toBeGreaterThan(3);
  expect(files.filter((f) => readFileSync(join('dist', f), 'utf8').includes('data-show'))).toEqual([]);
});

for (const path of ['/', '/owner', '/admin']) {
  test(`axe finds nothing on ${path}`, async ({ page }) => {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
