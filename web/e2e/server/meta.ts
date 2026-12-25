import { createHmac, randomBytes, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test as base } from './test.ts';

const OUR_ID = '100200300';
const SECRET = randomBytes(16).toString('hex');

interface Sent {
  to: string;
  text?: { body: string };
}
/** A server with WhatsApp on, and a stand-in for Meta that keeps what the server sends to phones. */
export const test = base.extend<{ sent: Sent[]; meta: { url: string; sent: Sent[] } }>({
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
      WHATSAPP_PHONE_NUMBER: '+961 1 000 000',
      WHATSAPP_APP_SECRET: SECRET,
      WHATSAPP_TOKEN: randomBytes(16).toString('hex'),
      WHATSAPP_VERIFY_TOKEN: randomBytes(16).toString('hex'),
    }),
});

/** What Meta calls us with when someone writes to our number */
export async function write(server: string, from: string, body: string): Promise<number> {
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
