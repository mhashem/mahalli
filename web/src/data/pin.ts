import type { User } from '../domain/events.ts';

const ROUNDS = 210_000;
const fromBase64 = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
const toBase64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

async function hashPin(pin: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const how = { name: 'PBKDF2', hash: 'SHA-256', salt: fromBase64(salt), iterations: ROUNDS };
  return toBase64(new Uint8Array(await crypto.subtle.deriveBits(how, key, 256)));
}

/** Works offline. Says who is selling; it is not a lock on the data (docs/architecture.md, Identity). */
export const checkPin = async (pin: string, of: Pick<User, 'pinSalt' | 'pinHash'>): Promise<boolean> =>
  (await hashPin(pin, of.pinSalt)) === of.pinHash;
