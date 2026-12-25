import type { Cash } from '../../domain/money.ts';

/** What the customer may see: never the drawer, a debt or another invoice. */
export interface ForCustomer {
  lines: { id: string; name: string; qty: number; sum: number }[];
  total: number;
  lira: number;
  /** The change, once the sale is finished */
  back: Cash | null;
  finished: boolean;
}
type Message = { type: 'hello' } | { type: 'show'; show: ForCustomer };

const NAME = 'mahalli-customer';
export const CUSTOMER_PATH = '/customer';

export function openCustomerDisplay(): void {
  window.open(CUSTOMER_PATH, NAME, 'popup,width=1024,height=600');
}

const send = (channel: BroadcastChannel, message: Message) =>
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a channel has none, unlike a window
  channel.postMessage(message);

/** The till's end. `latest` is asked for whenever a display opens. */
export function talkToCustomer(latest: () => ForCustomer): {
  show: (s: ForCustomer) => void;
  stop: () => void;
} {
  const channel = new BroadcastChannel(NAME);
  channel.addEventListener('message', (e: MessageEvent<Message>) => {
    if (e.data.type === 'hello') send(channel, { type: 'show', show: latest() });
  });
  return { show: (show) => send(channel, { type: 'show', show }), stop: () => channel.close() };
}
/** The display's end. */
export function listenToTill(onShow: (s: ForCustomer) => void): () => void {
  const channel = new BroadcastChannel(NAME);
  channel.addEventListener('message', (e: MessageEvent<Message>) => {
    if (e.data.type === 'show') onShow(e.data.show);
  });
  send(channel, { type: 'hello' });
  return () => channel.close();
}
