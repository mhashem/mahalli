/** What this device alone remembers. The shop's own options travel as events (`optionsSet`). */
const LOCK = 'mahalli-lock-minutes';
const DEFAULT_LOCK = 5;

/** Minutes without a tap before the PIN is asked again. */
export function lockMinutes(): number {
  const n = Number(localStorage.getItem(LOCK));
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_LOCK;
}
export const setLockMinutes = (minutes: number): void => localStorage.setItem(LOCK, String(minutes));

const LAST = 'mahalli-last-user';
export const lastUser = (): string | null => localStorage.getItem(LAST);
export const setLastUser = (id: string): void => localStorage.setItem(LAST, id);
