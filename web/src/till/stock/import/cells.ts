import { parseLira, parseNumber } from '../../../domain/money.ts';
import { plain } from '../../sell/find.ts';

export type Coin = 'usd' | 'lbp';
const LIRA = /ل\s*\.?\s*ل\.?|l\s*\.?\s*l\.?|lbp|lira|ليره(?: لبنانيه)?|ليرات/;
const DOLLAR = /\$|usd|dollars?|دولار/;
const MARK = new RegExp(`(?:${LIRA.source}|${DOLLAR.source})`);

/** Which money a cell or the name of a column speaks of, or null when it does not say. */
export function coinOf(text: string): Coin | null {
  const t = plain(text);
  // "l.l" also hides inside words such as "all": a mark stands next to digits, spaces or nothing
  const alone = (mark: RegExp) =>
    new RegExp(`(?:^|[\\s\\d.,(/])(?:ب?ال)?(?:${mark.source})(?=$|[\\s\\d)/])`).test(t);
  if (alone(LIRA)) return 'lbp';
  return DOLLAR.test(t) ? 'usd' : null;
}

/** A number with nothing around it but its money. Null when it is something else, such as "بكرا" or "-5". */
export function readNumber(cell: string, coin: Coin): number | null {
  const parts = plain(cell)
    .replace(/[\u200e\u200f\u2066-\u2069'\u00a0\u202f]/g, '')
    .split(MARK)
    .flatMap((p) => p?.replace(/^\s+|[\s.]+$/g, '').replace(/^\./, '0.') || []);
  if (parts.length !== 1) return null; // "$1 $200" is two numbers
  const text = (parts[0] ?? '').replace(/(\d)\s+(?=\d{3}(\D|$))/g, '$1');
  return coin === 'lbp' ? parseLira(text) : parseNumber(text);
}
