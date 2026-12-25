import { MAX_CENTS, MAX_LIRA, MAX_QTY, MAX_RATE } from '../../domain/limits.ts';
import { parseCents, parseLira, parseNumber } from '../../domain/money.ts';

/** What a box holds. An empty one has no value and no problem: nobody made a mistake yet. */
export interface Typed {
  value: number | null;
  /** What to do about it, for `error` of a `Field` */
  problem?: string;
}
export type Read = (text: string) => Typed;

const wrong = (problem: string): Typed => ({ value: null, problem });
function read(
  text: string,
  parse: (text: string) => number | null,
  check: (n: number) => string | null,
): Typed {
  if (!text.trim()) return { value: null };
  const value = parse(text);
  if (value === null) return wrong('اكتب رقم وبس');
  const problem = check(value);
  return problem === null ? { value } : wrong(problem);
}
const whole = (n: number, most: number, tooMuch: string): string | null => {
  if (!Number.isInteger(n)) return 'اكتب رقم كامل، بلا فواصل';
  return n > most ? tooMuch : null;
};
const TOO_MUCH = 'المبلغ أكبر من اللازم';

/** Dollars. What the server takes, so it can be said while the person types. */
export const typedCents: Read = (text) => read(text, parseCents, (n) => (n > MAX_CENTS ? TOO_MUCH : null));
export const typedLira: Read = (text) => read(text, parseLira, (n) => whole(n, MAX_LIRA, TOO_MUCH));
export const typedCount: Read = (text) =>
  read(text, parseNumber, (n) => whole(n, MAX_QTY, 'العدد أكبر من اللازم'));
export const typedRate: Read = (text) =>
  read(text, parseLira, (n) =>
    n < 1 || whole(n, MAX_RATE, '') !== null ? `السعر من 1 لـ ${MAX_RATE.toLocaleString('en-US')}` : null,
  );

/** A barcode as a scanner gives it: with Latin digits. Its letters stay, because to a scanner "A" is not "a". */
export const typedCode = (text: string): string =>
  text.trim().replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
