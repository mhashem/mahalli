import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { expect, test as base } from '../server/test.ts';
import { busyShop, OWNER, plain, signIn } from '../owner/steps.ts';

const OUR_ID = '100200300';
const SECRET = randomBytes(16).toString('hex');

interface Sent {
  to: string;
  text?: { body: string };
}
/** Stands in for Meta: keeps what the server sends to phones. */
const test = base.extend<{ sent: Sent[]; meta: { url: string; sent: Sent[] } }>({
  // oxlint-disable-next-line no-empty-pattern -- Playwright reads the names of the fixtures out of it
  meta: async ({}, use) => {
    const sent: Sent[] = [];
    const meta = createServer(async (req, res) => {
      const parts: Buffer[] = [];
      for await (const part of req) parts.push(part as Buffer);
      sent.push(JSON.parse(Buffer.concat(parts).toString()) as Sent);
      res.setHeader('Content-Type', 'application/json').end('{}');
    }).listen(0, '127.0.0.1');
    await once(meta, 'listening');
    await use({ url: `http://127.0.0.1:${(meta.address() as AddressInfo).port}`, sent });
    meta.closeAllConnections();
    meta.close();
  },
  sent: ({ meta }, use) => use(meta.sent),
  settings: ({ meta }, use) =>
    use({
      WHATSAPP_API_URL: meta.url,
      WHATSAPP_PHONE_NUMBER_ID: OUR_ID,
      WHATSAPP_APP_SECRET: SECRET,
      WHATSAPP_TOKEN: randomBytes(16).toString('hex'),
      WHATSAPP_VERIFY_TOKEN: randomBytes(16).toString('hex'),
    }),
});

/** What Meta calls us with when someone writes to our number */
async function write(server: string, from: string, body: string): Promise<number> {
  const message = { id: `wamid.${randomUUID()}`, from, type: 'text', text: { body } };
  const value = { metadata: { phone_number_id: OUR_ID }, messages: [message] };
  const call = JSON.stringify({ entry: [{ changes: [{ value }] }] });
  const signature = createHmac('sha256', SECRET).update(call).digest('hex');
  const answer = await fetch(`${server}/api/v1/webhook/whatsapp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Hub-Signature-256': `sha256=${signature}` },
    body: call,
  });
  return answer.status;
}

test('1 by WhatsApp is the number of the portal, and someone else gets none', async ({
  page,
  server,
  signUp,
  sent,
}) => {
  const { first, second } = await busyShop(server.url, await signUp(OWNER));
  await signIn(page);
  await expect(page.locator('.mh-amount-hero')).toContainText('$8.75'); // 5 × 1.00 + 0.75, and 4 × 0.75
  await expect(page.getByRole('main')).toContainText('$5.75');

  expect(await write(server.url, '9613000001', '1')).toBe(200);
  await expect.poll(() => sent.length, { timeout: 15_000 }).toBe(1);
  expect(sent[0]?.to).toBe('9613000001');
  const answer = plain(sent[0]?.text?.body ?? '');
  for (const said of ['المجموع: $8.75', `${first.name}: $5.75`, `${second.name}: $3.00`])
    expect(answer).toContain(said);

  await write(server.url, '9613000099', '1');
  await expect.poll(() => sent.length, { timeout: 15_000 }).toBe(2);
  expect(sent[1]?.to).toBe('9613000099');
  expect(sent[1]?.text?.body).not.toMatch(/\$|الحمرا|جبيل/);
});
