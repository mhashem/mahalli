/** Every till counts its own invoices, so two of them never give the same number, also without a network. */
const SERIES = 1_000_000;
const BEFORE_FIRST = 1000;

/**
 * The number as people see it: `2-1003` is the invoice 1003 of till 2. Those from before tills had their own are shown
 * as they are. The marks around it keep its order among Arabic words, and keep a spreadsheet from reading a date.
 */
export const invoiceLabel = (no: number): string =>
  no < SERIES ? String(no) : `\u2066${Math.floor(no / SERIES)}-${no % SERIES}\u2069`;

const unmarked = (text: string): string => text.replace(/[\u2066\u2069]/g, '');

/** What a person may type to find it, or paste from a receipt: the whole of it, or only what comes after the till. */
export const isInvoice = (no: number, typed: string): boolean =>
  [unmarked(invoiceLabel(no)), String(no % SERIES)].some((x) => x.startsWith(unmarked(typed)));

/** The highest number that this till gave, among all there are. */
export const lastOf = (till: number, numbers: readonly number[]): number =>
  numbers.reduce(
    (last, no) => (Math.floor(no / SERIES) === till ? Math.max(last, no) : last),
    till * SERIES + BEFORE_FIRST,
  );
