import type { IncomingMessage, ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import { AxeBuilder } from '@axe-core/playwright';
import { expect, test as base, type Page } from '@playwright/test';
import { preview, type Plugin } from 'vite';
import type { ShopEvent } from '../../src/domain/events.ts';
import { fold, type State } from '../../src/domain/state.ts';
import { dayEvents } from '../../test/screens/day.ts';
import { OWNER, shopEvents } from '../../test/screens/shop.ts';
import { FakeServer } from '../../test/till/fake-server.ts';
import { RANA } from '../../test/till/shop.ts';

export const TOKEN = 'a1'.repeat(32);
/** The code of a second till of the branch */
export const TOKEN_2 = 'b2'.repeat(32);
export const DEVICE = { id: 'd1', name: 'الكاشير', number: 1, branchId: 'b1' };

/** The built app with its real service worker, in front of the pretend server of the data layer. */
class Site {
  url = '';
  server = new FakeServer();
  /** How far the server's clock is from ours */
  clockOff = 0;

  reset(): void {
    this.server = new FakeServer();
    this.server.enroll(TOKEN);
    this.server.people = [OWNER, RANA];
    this.clockOff = 0;
    for (const event of shopEvents()) this.server.add(event);
  }
  /** Sales, debts and expenses of today, for the screens that look back */
  addDay(sales?: number): void {
    for (const event of dayEvents(sales)) this.server.add(event);
  }
  events = (): ShopEvent[] => this.server.events();
  /** What the server would add up from all it got */
  state = (): State => fold(this.server.events());

  private reply(req: IncomingMessage, body: string): { status: number; body: unknown } {
    const authorization = req.headers.authorization ?? null;
    if (req.url === '/api/v1/sync') return this.server.handle(authorization, JSON.parse(body));
    if (req.url === '/healthz') return { status: 200, body: 'ok' };
    const token = authorization?.replace('Bearer ', '') ?? '';
    const device = token === TOKEN_2 ? { ...DEVICE, id: 'd2', number: 2 } : DEVICE;
    return this.server.tokens.has(token)
      ? { status: 200, body: device }
      : { status: 401, body: { error: { code: 'unauthorized', message: 'لأ' } } };
  }
  async answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part as Buffer);
    const { status, body } = this.reply(req, Buffer.concat(parts).toString());
    res.statusCode = status;
    res.setHeader('Date', new Date(Date.now() + this.clockOff).toUTCString());
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(body));
  }
}

const routes = (site: Site): Plugin => ({
  name: 'fake-server',
  configurePreviewServer({ middlewares }) {
    middlewares.use((req, res, next) => {
      const ours = ['/api/v1/sync', '/api/v1/device', '/healthz'].includes(req.url ?? '');
      if (ours) site.answer(req, res).catch(next);
      else next();
    });
  },
});

export const test = base.extend<{ site: Site }, { running: Site }>({
  running: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright wants the braces
    async ({}, give) => {
      const site = new Site();
      const web = await preview({
        configFile: false,
        root: fileURLToPath(new URL('../..', import.meta.url)),
        plugins: [routes(site)],
        preview: { port: 4300 },
        logLevel: 'error',
      });
      site.url = web.resolvedUrls?.local[0] ?? '';
      await give(site);
      await web.close();
    },
    { scope: 'worker' },
  ],
  site: async ({ running }, give) => {
    running.reset();
    await give(running);
  },
});

/** Opens the address that the owner's QR holds, and goes past the offer to install. */
export async function enroll(page: Page, site: Site, token = TOKEN): Promise<void> {
  await page.goto(`${site.url}#enroll=${token}`);
  await page.getByRole('button', { name: 'بعدين' }).click();
  await expect(page.getByRole('heading', { name: 'مين عم يشتغل؟' })).toBeVisible();
}
export async function pin(page: Page, digits = '1234'): Promise<void> {
  for (const d of digits) await page.getByRole('button', { name: d, exact: true }).click();
}
export async function signIn(page: Page, name = OWNER.name): Promise<void> {
  await page.getByRole('button', { name, exact: true }).click();
  await pin(page);
  // working the PIN out takes long on purpose, and longer on a busy machine
  await expect(page.getByRole('banner')).toBeVisible({ timeout: 15_000 });
}
/** A till with someone at it, ready to sell. */
export async function openShop(page: Page, site: Site, name?: string): Promise<void> {
  await enroll(page, site);
  await signIn(page, name);
}
/** Another screen, also one that is behind «المزيد» on a phone. */
export async function goTo(page: Page, name: string): Promise<void> {
  const inNav = page.getByRole('navigation').getByRole('button', { name, exact: true });
  if (await inNav.isVisible()) await inNav.click();
  else {
    await page.getByRole('navigation').getByRole('button', { name: 'المزيد' }).click();
    await page.getByRole('main').getByRole('button', { name, exact: true }).click();
  }
  // over the shelf stands the name of the shop
  if (name !== 'بيع') await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
}
/** Past the PIN of the first person, to another one who works on the same till. */
export async function changePerson(page: Page, name: string): Promise<void> {
  await page.getByTitle('قفّل الشاشة').click();
  await signIn(page, name);
}
/** On a phone the list and what is chosen in it take turns. */
export async function backToList(page: Page): Promise<void> {
  if (isPhone(page)) await page.getByRole('main').getByRole('button', { name: 'رجوع' }).click();
}
export const tile = (page: Page, name: string) => page.locator('.mh-tile', { hasText: name });
/** The invoice of the design: $6.65. */
export async function fill(page: Page): Promise<void> {
  for (const name of ['خبز عربي', 'خبز عربي', 'حليب', 'لبنة']) await tile(page, name).click();
}
/** On a phone the invoice is behind a bar. */
export async function openInvoice(page: Page): Promise<void> {
  const bar = page.getByRole('button', { name: /^الفاتورة \(/ });
  if (await bar.isVisible()) await bar.click();
}
export const button = (page: Page, name: string | RegExp) =>
  page.getByRole('button', typeof name === 'string' ? { name, exact: true } : { name });
export const isPhone = (page: Page): boolean => (page.viewportSize()?.width ?? 0) < 820;

/** Text whose dots or tail are cut off by a box that hides what is over its edge. The font says it needs less. */
const cutText = () => {
  const pen = document.createElement('canvas').getContext('2d');
  const boxes = document.querySelectorAll('.mh-tile__name, .sell__name, .import__columns .mh-field__note');
  return [...boxes].flatMap((box) => {
    const text = document.createRange();
    text.selectNodeContents(box);
    const line = [...text.getClientRects()].at(0);
    if (!pen || !line) return [];
    pen.font = getComputedStyle(box).font;
    const ink = pen.measureText(box.textContent);
    const bottom = line.bottom - ink.fontBoundingBoxDescent + ink.actualBoundingBoxDescent;
    return bottom > box.getBoundingClientRect().bottom + 0.5 ? [box.textContent] : [];
  });
};
/** Nothing is cut, accessible, and in Arabic: the only Latin words are what people here call them. */
export async function check(page: Page, allowed: RegExp = /barcode|Excel/g): Promise<void> {
  // the short animations change colours while they run
  await page.waitForFunction(() => document.getAnimations().every((a) => a.playState !== 'running'));
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  expect(await page.evaluate(cutText)).toEqual([]);
  const text = await page.evaluate(() => {
    const said = [...document.querySelectorAll('[aria-label],[title],[placeholder]')].flatMap((e) =>
      ['aria-label', 'title', 'placeholder'].map((a) => e.getAttribute(a) ?? ''),
    );
    return [document.body.innerText, ...said].join('\n');
  });
  expect(text.replace(allowed, '').match(/[A-Za-z]+/g) ?? []).toEqual([]);
}
