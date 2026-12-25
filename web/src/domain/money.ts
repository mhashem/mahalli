/** Dollars are whole cents and lira are whole pounds: no fractions, so totals always add up. */
export type Cents = number;
export type Lira = number;

export const LIRA_STEP = 1000;
export const toLira = (c: Cents, rate: number): Lira => Math.round((c * rate) / 100 / LIRA_STEP) * LIRA_STEP;

export interface Cash {
  u: Cents;
  l: Lira;
}

/** Enough when the dollars cover it, or when everything given covers the rounded lira price. */
export const covers = (due: Cents, paid: Cash, rate: number): boolean =>
  paid.u >= due || (paid.u * rate) / 100 + paid.l >= toLira(due, rate);

/** Change: whole dollars, and what is left in lira to the nearest thousand. */
export function change(due: Cents, paid: Cash, rate: number): Cash {
  if (paid.l > 0) {
    // paid in lira: the price is the rounded lira price the customer was shown
    const over = Math.max(0, (paid.u * rate) / 100 + paid.l - toLira(due, rate)),
      whole = Math.floor(over / rate);
    return { u: whole * 100, l: Math.round((over - whole * rate) / LIRA_STEP) * LIRA_STEP };
  }
  const over = Math.max(0, Math.round(paid.u + (paid.l * 100) / rate) - due);
  const u = Math.floor(over / 100) * 100;
  return { u, l: toLira(over - u, rate) };
}

/** What notes are worth in dollars, to the nearest cent. */
export const worth = (c: Cash, rate: number): Cents => Math.round((c.u * rate + c.l * 100) / rate);

/**
 * Notes given for something due: how much of it they pay, and what goes back. After the dollars the lira price of the
 * rest, rounded as people are shown it, pays all of it, and so does the rounded price of the whole.
 */
export function payOff(due: Cents, paid: Cash, rate: number): { amount: Cents; back: Cash } {
  const rest = due - paid.u;
  if (rest <= 0) return { amount: due, back: change(due, paid, rate) };
  if (paid.l >= toLira(rest, rate)) return { amount: due, back: change(rest, { u: 0, l: paid.l }, rate) };
  const amount = covers(due, paid, rate) ? due : Math.min(due, worth(paid, rate));
  return { amount, back: { u: 0, l: 0 } };
}

/** Reads what a person typed: "1.5", "1,5" and Arabic digits. Null when it is not an amount. */
export function parseNumber(text: string): number | null {
  const t = text
    .trim()
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/٫/g, '.')
    .replace(/٬/g, '')
    .replace(/^(\d+),(\d{1,2})$/, '$1.$2')
    .replace(/,/g, '');
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : null;
}
/** Null too for parts of a cent: «1.500» may be meant as 1,500, so ask instead of guessing. */
export const parseCents = (text: string): Cents | null => {
  const n = parseNumber(text);
  return n === null || /[.٫][^.٫]{3,}$/.test(text.trim()) ? null : Math.round(n * 100);
};

/** Lira have no fractions, so a dot before three digits is between the thousands: "67.500", "3.000.000". */
export function parseLira(text: string): Lira | null {
  return parseNumber(text.trim().replace(/[.٫](?=[\d٠-٩]{3}(?![\d٠-٩]))/g, ''));
}

const ltr = (s: string) => `\u2066${s}\u2069`;
export const usd = (c: Cents): string =>
  ltr(
    `${c < 0 ? '-' : ''}$${(Math.abs(c) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`,
  );
export const lbp = (l: Lira): string => `${ltr(Math.round(l).toLocaleString('en-US'))} ل.ل`;
export const cash = (c: Cash, none = 'ولا شي'): string =>
  [c.u ? (c.u % 100 ? usd(c.u) : ltr(`$${c.u / 100}`)) : '', c.l ? lbp(c.l) : '']
    .filter(Boolean)
    .join(' و') || none;
