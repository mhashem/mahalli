import { isEmpty, newFlow, type Flow } from './flow.ts';

/**
 * The invoice in the making. The tab keeps it, so it outlives a reload, another screen and the lock, and two tabs have
 * one each. The device keeps a copy for an hour, for an app that was closed.
 */
const HOUR = 60 * 60_000;
const key = (branchId: string) => `mahalli-invoice-${branchId}`;
interface Copy {
  at: number;
  flow: Partial<Flow>;
}

const nothingIn = (f: Flow): boolean => isEmpty(f) && f.held === null;
/** What is left to do of it: a finished sale is never offered again. */
const unsold = (f: Flow): Flow => (f.step === 'done' ? newFlow(f.held) : f);

function read<T>(from: Storage, branchId: string): Partial<T> {
  try {
    return JSON.parse(from.getItem(key(branchId)) ?? '{}') as Partial<T>;
  } catch {
    return {};
  }
}
export const kept = (branchId: string): Flow => ({ ...newFlow(), ...read<Flow>(sessionStorage, branchId) });

/** Only one open page writes the copy: two would give the same invoice to two customers. */
const ours = new Set<string>();
function copy(branchId: string, flow: Flow): void {
  if (!ours.has(branchId)) return;
  const left = unsold(flow);
  // first, so that no old invoice stays behind when there is no room for this one
  localStorage.removeItem(key(branchId));
  if (nothingIn(left)) return;
  try {
    localStorage.setItem(key(branchId), JSON.stringify({ at: Date.now(), flow: left } satisfies Copy));
  } catch {
    // a full disk costs the copy and not the sale: the tab still has the invoice
  }
}
export function keep(branchId: string, flow: Flow): void {
  sessionStorage.setItem(key(branchId), JSON.stringify(flow));
  copy(branchId, flow);
}

type Hear = (branchId: string, flow: Flow) => void;
const hearing = new Set<Hear>();
/** Tells a selling screen that is already drawn what a closed page left: its next tap would write over it. */
export function onBrought(hear: Hear): () => void {
  hearing.add(hear);
  return () => void hearing.delete(hear);
}

function takeOver(branchId: string): void {
  ours.add(branchId);
  const { at = 0, flow } = read<Copy>(localStorage, branchId);
  const fresh = Math.abs(Date.now() - at) < HOUR;
  const mine = kept(branchId);
  if (!flow || !fresh || !nothingIn(mine)) return copy(branchId, mine);
  const brought = { ...newFlow(), ...flow };
  keep(branchId, brought);
  hearing.forEach((hear) => hear(branchId, brought));
}

const asked = new Set<string>();
/** Brings back what a closed app left, and keeps a copy from now on, or from when the page that does it is closed. */
export function keepOnDevice(branchId: string): void {
  if (asked.has(branchId) || !navigator.locks) return;
  asked.add(branchId);
  void navigator.locks.request(key(branchId), () => {
    takeOver(branchId);
    return new Promise<never>(() => {}); // until the page is gone
  });
}
