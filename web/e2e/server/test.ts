import { test as base, type APIRequestContext } from '@playwright/test';
import { fakeMeta, type FakeMeta } from './meta.ts';
import { build, PASSWORD, realServer, type RealServer } from './server.ts';

/** Someone who calls the api without a browser, to prepare what a test needs. It keeps its cookie. */
export interface Caller {
  get: <T>(path: string) => Promise<T>;
  /** Fails the test when the server refuses. */
  send: <T>(method: string, path: string, body: unknown) => Promise<T>;
}
const caller = (api: APIRequestContext): Caller => {
  const send = async <T>(method: string, path: string, data?: unknown) => {
    const r = await api.fetch(`/api/v1${path}`, { method, data });
    if (!r.ok()) throw new Error(`${method} ${path}: ${r.status()} ${await r.text()}`);
    return (r.status() === 204 ? undefined : await r.json()) as T;
  };
  return { send, get: (path) => send('GET', path) };
};

export const ADMIN = { name: 'نور', phone: '03 900 000' };

interface Shop {
  account: string;
  name: string;
  phone: string;
}
interface Fixtures {
  /** `test.use({ whatsapp: true })` turns WhatsApp on in the server. */
  whatsapp: boolean;
  meta: FakeMeta;
  server: RealServer;
  /** A caller without a session yet */
  guest: () => Promise<Caller>;
  /** Signs up a new account, with one branch «الحمرا», and gives its owner. */
  signUp: (shop: Shop) => Promise<Caller>;
  /** A platform admin, `ADMIN`, signed in */
  admin: Caller;
}

/** Tests against the real server: each has one of its own, with an empty database. `page` opens the built app on it. */
export const test = base.extend<Fixtures, { built: void }>({
  built: [
    // oxlint-disable-next-line no-empty-pattern -- Playwright reads the names of the fixtures out of it
    async ({}, use) => {
      await build();
      await use();
    },
    { scope: 'worker', auto: true, timeout: 15 * 60_000 },
  ],
  whatsapp: [false, { option: true }],
  // oxlint-disable-next-line no-empty-pattern -- as above
  meta: async ({}, use) => {
    const meta = await fakeMeta();
    await use(meta);
    meta.end();
  },
  server: [
    async ({ whatsapp, meta }, use) => {
      const server = await realServer(whatsapp ? meta.settings : {});
      await use(server);
      await server.end();
    },
    { timeout: 60_000 },
  ],
  baseURL: ({ server }, use) => use(server.url),
  guest: async ({ playwright, server }, use) => {
    const open: APIRequestContext[] = [];
    await use(async () => {
      const api = await playwright.request.newContext({
        baseURL: server.url,
        extraHTTPHeaders: { 'X-Mahalli': '1' },
      });
      open.push(api);
      return caller(api);
    });
    await Promise.all(open.map((api) => api.dispose()));
  },
  signUp: ({ guest }, use) =>
    use(async (shop) => {
      const owner = await guest();
      const branch = { name: 'الحمرا', area: 'بيروت', rate: 89_500, openU: 0, openL: 0 };
      await owner.send('POST', '/signup', { ...shop, password: PASSWORD, branch });
      return owner;
    }),
  admin: async ({ server, guest }, use) => {
    await server.makeAdmin(ADMIN.name, ADMIN.phone);
    const admin = await guest();
    await admin.send('POST', '/admin/login', { phone: ADMIN.phone, password: PASSWORD });
    await use(admin);
  },
});
export { expect } from '@playwright/test';
export { PASSWORD };
