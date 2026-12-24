/** Slows down who tries PINs one after the other. Kept on the device, so a reload does not start again. */
const KEY = 'mahalli-pin-tries';
export const TRIES = 5;
export const WAIT = 30_000;

interface Tries {
  wrong: number;
  until: number;
}
function read(): Tries {
  try {
    const kept = JSON.parse(localStorage.getItem(KEY) ?? '') as Tries;
    if (Number.isFinite(kept.wrong) && Number.isFinite(kept.until)) return kept;
  } catch {
    // nothing kept yet
  }
  return { wrong: 0, until: 0 };
}
const write = (t: Tries) => localStorage.setItem(KEY, JSON.stringify(t));

/** Milliseconds until the next try. Never more than one wait, whatever happened to the device's clock. */
export const waitLeft = (now = Date.now()): number => Math.min(WAIT, Math.max(0, read().until - now));

export function wrongPin(now = Date.now()): void {
  const wrong = read().wrong + 1;
  write(wrong >= TRIES ? { wrong: 0, until: now + WAIT } : { wrong, until: 0 });
}
export const rightPin = (): void => localStorage.removeItem(KEY);
