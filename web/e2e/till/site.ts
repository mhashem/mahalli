import { fileURLToPath } from 'node:url';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { test as base, type Page } from '@playwright/test';
import { createServer, type Plugin } from 'vite';
import { FakeServer } from '../../test/till/fake-server.ts';
import { RANA } from '../../test/till/shop.ts';
import type { Shop } from './harness.ts';

declare global {
  interface Window {
    shop: Shop;
  }
}

class Site {
  url = '';
  server = new FakeServer();
  worker = 1;
  reset(): void {
    this.server = new FakeServer();
    this.server.enroll('t1');
    this.server.people = [RANA];
    this.worker = 1;
  }

  async answer(req: IncomingMessage, res: ServerResponse): Promise<void> {
    if (req.url === '/sw.js') {
      res.setHeader('Content-Type', 'text/javascript');
      res.end(`// ${this.worker}
        addEventListener('message', (e) => e.data?.type === 'SKIP_WAITING' && self.skipWaiting());`);
      return;
    }
    const parts: Buffer[] = [];
    for await (const part of req) parts.push(part as Buffer);
    const { status, body } = this.server.handle(
      req.headers.authorization ?? null,
      JSON.parse(Buffer.concat(parts).toString()),
    );
    res.statusCode = status;
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify(body));
  }
}

const routes = (site: Site): Plugin => ({
  name: 'fake-server',
  configureServer({ middlewares }) {
    middlewares.use((req, res, next) => {
      const ours = req.url === '/sw.js' || req.url === '/api/v1/sync';
      if (ours) site.answer(req, res).catch(next);
      else next();
    });
  },
});

/** A web server of its own for each worker, so tests never see each other's sales. */
export const test = base.extend<{ site: Site }, { running: Site }>({
  running: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright wants the braces
    async ({}, give) => {
      const site = new Site();
      const web = await createServer({
        configFile: false,
        root: fileURLToPath(new URL('../..', import.meta.url)),
        plugins: [routes(site)],
        server: { port: 4182, hmr: false },
        optimizeDeps: { noDiscovery: true },
        logLevel: 'error',
      });
      await web.listen();
      site.url = `${web.resolvedUrls?.local[0]}e2e/till/harness.html`;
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

export async function visit(page: Page, site: Site): Promise<void> {
  await page.goto(site.url);
  await page.waitForFunction(() => 'shop' in window);
}
export async function openTill(page: Page, site: Site): Promise<void> {
  await visit(page, site);
  await page.evaluate(() => window.shop.begin());
}
