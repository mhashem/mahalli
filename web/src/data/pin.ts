import type { User } from '../domain/events.ts';

const ROUNDS = 210_000;
const fromHex = (text: string) => Uint8Array.from(text.match(/../g) ?? [], (pair) => parseInt(pair, 16));
const toHex = (bytes: Uint8Array) => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
/** The server hashes plain digits; a phone's keyboard may give Arabic ones. */
const plain = (pin: string) => pin.replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));

async function hashPin(pin: string, salt: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(plain(pin)), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const how = { name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(salt), iterations: ROUNDS };
  return toHex(new Uint8Array(await crypto.subtle.deriveBits(how, key, 256)));
}

/** Works offline. Says who is selling; it is not a lock on the data (docs/architecture.md, Identity). */
export const checkPin = async (pin: string, of: Pick<User, 'pinSalt' | 'pinHash'>): Promise<boolean> =>
  (await hashPin(pin, of.pinSalt)) === of.pinHash;
