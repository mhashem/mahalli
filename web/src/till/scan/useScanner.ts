import { useCallback, useEffect, useEffectEvent, useRef } from 'react';
import { MAX_ID } from '../../domain/limits.ts';

/**
 * A scanner is a keyboard that types a code faster than any hand, and then Enter or Tab. Milliseconds for a key on
 * average; one key alone may come late, because a busy tablet or a wireless scanner stumbles now and then.
 */
const FAST = 60;
const STUMBLE = 250;
const SHORTEST = 4;

/** What a key means whatever the language of the keyboard is: with Arabic on, a scanner's letters come out Arabic. */
export function typedBy({ key, code, shiftKey }: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey'>): string {
  if (/^[\x20-\x7e]$/.test(key)) return key;
  if (key.length > 1) return '';
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(code)?.[1];
  const letter = /^Key([A-Z])$/.exec(code)?.[1];
  return digit ?? (shiftKey ? letter : letter?.toLowerCase()) ?? '';
}

/** Puts the keys together and gives a code when its last key arrives. */
export class Burst {
  private text = '';
  private from = 0;
  private last = 0;
  /** True when the last key was the first of what may be a code. */
  begun = false;
  /** The code that this key ends, or null. */
  key(e: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'timeStamp'>): string | null {
    if (e.key === 'Shift') return null;
    if (e.timeStamp - this.last > STUMBLE) this.text = '';
    if (this.text === '') this.from = e.timeStamp;
    this.last = e.timeStamp;
    this.begun = false;
    if (e.key !== 'Enter' && e.key !== 'Tab') {
      const typed = typedBy(e);
      this.begun = this.text === '' && typed !== '';
      this.text += typed;
      return null;
    }
    const { text } = this;
    this.text = '';
    const fast = e.timeStamp - this.from <= FAST * text.length;
    return fast && text.length >= SHORTEST && text.length <= MAX_ID ? text : null;
  }
}

/** The same goods read by two scanners: a 12-digit code is the 13-digit one without its first zero. */
export const sameCode = (a: string, b: string): boolean =>
  a !== '' && a.replace(/^0+/, '') === b.replace(/^0+/, '');

/** Hears a scanner wherever the focus is. An open sheet keeps its keys: someone may be typing in it. */
export function useScanner(onCode: (code: string) => void): void {
  const heard = useEffectEvent(onCode);
  useEffect(() => {
    const burst = new Burst();
    const listen = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || document.querySelector('dialog[open]')) return;
      const code = burst.key(e);
      if (code === null) return;
      // the Enter would also press the button that has the focus
      e.preventDefault();
      e.stopPropagation();
      heard(code);
    };
    addEventListener('keydown', listen, true);
    return () => removeEventListener('keydown', listen, true);
  }, []);
}

export const SCANNED = 'هيدا barcode. خلّص هون أول، وبعدين مرّر الغرض.';

/**
 * For a sheet where people type. A scanner there would write its code as a price, a name or what the customer gave.
 * `remember` is called before the first key, and what it returns puts the sheet back as it was and says `SCANNED`.
 */
export function useNoScan(remember: () => () => void): void {
  const now = useEffectEvent(remember);
  useEffect(() => {
    const burst = new Burst();
    let putBack = () => {};
    const listen = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const code = burst.key(e);
      if (burst.begun) putBack = now();
      if (code === null) return;
      e.preventDefault();
      e.stopPropagation();
      putBack();
    };
    addEventListener('keydown', listen, true);
    return () => removeEventListener('keydown', listen, true);
  }, []);
}

/**
 * For a place that acts on its last key by itself, as the PIN does, when a scanner's Enter has not come yet. Answers
 * whether that key was a scanner's: more keys follow it at once. Only after a key as fast as a scanner's does it wait.
 */
export function useIsScan(): () => Promise<boolean> {
  const last = useRef({ at: -Infinity, fast: false });
  useEffect(() => {
    const listen = () => {
      const at = performance.now();
      last.current = { at, fast: at - last.current.at <= FAST };
    };
    addEventListener('keydown', listen, true);
    return () => removeEventListener('keydown', listen, true);
  }, []);
  return useCallback(async () => {
    const { at, fast } = last.current;
    if (!fast || performance.now() - at > FAST) return false;
    for (let seen = NaN; seen !== last.current.at;) {
      seen = last.current.at;
      await new Promise((later) => setTimeout(later, STUMBLE));
    }
    return last.current.at !== at;
  }, []);
}
