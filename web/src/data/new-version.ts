const HOUR = 3_600_000;

/** Asks the waiting version to take over, and reloads this tab when it has. */
function moveTo(waiting: ServiceWorker | null): void {
  if (!waiting) return location.reload(); // another tab has moved on already
  waiting.addEventListener('statechange', () => {
    if (waiting.state === 'activated') location.reload();
  });
  // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker has none, unlike a window
  waiting.postMessage({ type: 'SKIP_WAITING' });
}

/**
 * Says when a newer version of the app waits, and gives the function that moves to it. Nothing reloads until
 * that is called, and then only this tab: another one may be in the middle of a sale.
 */
export async function watchVersion(onReady: (move: () => void) => void): Promise<void> {
  const registration = await navigator.serviceWorker?.register('/sw.js').catch(() => null);
  if (!registration) return; // there is none in development
  const offer = () => {
    if (registration.waiting && registration.active) onReady(() => moveTo(registration.waiting));
  };
  const follow = () => registration.installing?.addEventListener('statechange', offer);
  offer();
  follow();
  registration.addEventListener('updatefound', follow);
  // a till stays open for weeks, and the browser alone only looks when a page is opened
  setInterval(() => void registration.update().catch(() => {}), HOUR);
}
