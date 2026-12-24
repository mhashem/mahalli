import { useEffect, useEffectEvent } from 'react';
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
  /** The code that this key ends, or null. */
  key(e: Pick<KeyboardEvent, 'key' | 'code' | 'shiftKey' | 'timeStamp'>): string | null {
    if (e.key === 'Shift') return null;
    if (e.timeStamp - this.last > STUMBLE) this.text = '';
    if (this.text === '') this.from = e.timeStamp;
    this.last = e.timeStamp;
    if (e.key !== 'Enter' && e.key !== 'Tab') {
      this.text += typedBy(e);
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
