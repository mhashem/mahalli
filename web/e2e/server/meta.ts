import { createHmac, randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

const NUMBER_ID = '1000001';
const SECRET = 'a made up app secret';

/** Stands in for Meta: takes what the server sends, and brings it what people write. */
export interface FakeMeta {
  /** For a server that speaks to this one */
  settings: Record<string, string>;
  /** Whom the server wrote to, oldest first */
  sentTo: string[];
  /** Someone writes to our number. `from` is all digits: `9613000001`. */
  write: (server: string, from: string, text: string) => Promise<void>;
  end: () => void;
}

export async function fakeMeta(): Promise<FakeMeta> {
  const sentTo: string[] = [];
  const meta = createServer((request, answer) => {
    let body = '';
    request.on('data', (d: Buffer) => (body += d));
    request.on('end', () => {
      sentTo.push((JSON.parse(body) as { to: string }).to);
      answer.setHeader('Content-Type', 'application/json').end('{"messages":[{"id":"wamid.1"}]}');
    });
  }).listen(0, '127.0.0.1');
  await once(meta, 'listening');
  return {
    settings: {
      WHATSAPP_API_URL: `http://127.0.0.1:${(meta.address() as AddressInfo).port}`,
      WHATSAPP_PHONE_NUMBER: '+961 1 000 000',
      WHATSAPP_PHONE_NUMBER_ID: NUMBER_ID,
      WHATSAPP_TOKEN: 'made-up-token',
      WHATSAPP_APP_SECRET: SECRET,
      WHATSAPP_VERIFY_TOKEN: 'made-up-verify',
    },
    sentTo,
    write: async (server, from, text) => {
      const message = { id: randomUUID(), from, type: 'text', text: { body: text } };
      const value = { metadata: { phone_number_id: NUMBER_ID }, messages: [message] };
      const body = JSON.stringify({ entry: [{ changes: [{ value }] }] });
      const signature = createHmac('sha256', SECRET).update(body).digest('hex');
      const headers = { 'X-Hub-Signature-256': `sha256=${signature}` };
      const r = await fetch(`${server}/api/v1/webhook/whatsapp`, { method: 'POST', headers, body });
      if (!r.ok) throw new Error(`webhook: ${r.status} ${await r.text()}`);
    },
    end: () => void meta.close(),
  };
}
