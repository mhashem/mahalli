import { guess, type Guess } from './columns.ts';
import { readTable } from './paste.ts';

const THOUSANDS = /^\d{1,3}(,\d{3})*$/;
const joins = (left: string, right: string) => THOUSANDS.test(left) && /^\d{3}(\.\d+)?$/.test(right);

/** Every way to put `extra` pairs of a row together again. */
function ways(row: string[], extra: number): string[][] {
  if (extra === 0) return [row];
  const all = row.flatMap((cell, i) => {
    const next = row[i + 1];
    return next !== undefined && joins(cell, next)
      ? ways([...row.slice(0, i), `${cell},${next}`, ...row.slice(i + 2)], extra - 1)
      : [];
  });
  return [...new Map(all.map((r) => [r.join('\t'), r])).values()];
}
const MOST = 3; // more is not one price that was cut

/**
 * A list with commas between the cells and also inside 67,500: the price falls apart, and "67" would be read as
 * the price. When a row is longer than the names of the columns and there is only one way to mend it, that is
 * the row. Otherwise it is left as it is, and `plan` says that it cannot be read.
 */
function mend(row: string[], width: number): string[] {
  const extra = row.length - width;
  if (extra <= 0 || extra > MOST) return row;
  const [only, another] = ways(row, extra);
  return only && !another ? only : row;
}

export interface Sheet {
  rows: string[][];
  guess: Guess;
}
/** What was pasted, as rows and columns. */
export function understand(text: string): Sheet {
  const rows = readTable(text);
  const first = guess(rows);
  const width = rows[first.head]?.length ?? 0;
  if (width === 0 || text.includes('\t') || rows.every((r) => r.length <= width))
    return { rows, guess: first };
  const mended = rows.map((r, i) => (i > first.head ? mend(r, width) : r));
  // whether a price is in lira can only be seen now
  return { rows: mended, guess: guess(mended) };
}
