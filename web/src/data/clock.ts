/** How far this device's clock is ahead of the server's, in milliseconds. Null when the server did not say. */
export async function clockAhead(send: typeof fetch = fetch): Promise<number | null> {
  const from = Date.now();
  const answer = await send('/healthz', { cache: 'no-store' }).catch(() => null);
  const server = Date.parse(answer?.headers.get('Date') ?? '');
  // the server's time is of some moment while we waited, and has no fractions of a second
  return Number.isNaN(server) ? null : (from + Date.now()) / 2 - server;
}
