/** What stands between two cells, the surest first: a comma may also be inside a price. */
const SEPARATORS = ['\t', ';', '؛', ',', '|', '،'];

/** The first one that most of the lines have. */
function separatorOf(lines: string[]): string {
  const some = lines.filter((l) => l.trim()).slice(0, 50);
  return SEPARATORS.find((s) => some.filter((l) => l.includes(s)).length * 2 >= some.length) ?? '\t';
}

interface Cell {
  value: string;
  end: number;
}
/** A cell inside quotes, or null when the quote is only a letter of the text, such as the inch of a screen. */
function quoted(text: string, from: number, separator: string): Cell | null {
  let value = '';
  for (let i = from + 1; ;) {
    const quote = text.indexOf('"', i);
    if (quote < 0) return null;
    value += text.slice(i, quote);
    const next = text[quote + 1];
    if (next === undefined || next === separator || next === '\n') return { value, end: quote + 1 };
    if (next !== '"') return null;
    value += '"';
    i = quote + 2;
  }
}
function bare(text: string, from: number, separator: string): Cell {
  let end = from;
  while (end < text.length && text[end] !== separator && text[end] !== '\n') end++;
  return { value: text.slice(from, end), end };
}

function split(text: string, separator: string): string[][] {
  const rows: string[][] = [[]];
  for (let at = 0; at <= text.length;) {
    const cell = (text[at] === '"' && quoted(text, at, separator)) || bare(text, at, separator);
    rows.at(-1)?.push(cell.value.trim());
    if (text[cell.end] === '\n') rows.push([]);
    at = cell.end + 1;
  }
  return rows;
}

/** What turns the direction of a text around. A barcode with one of them inside looks right and is never found. */
const UNSEEN = /[\ufeff\0\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;
/** The first line that Excel writes in some countries: `sep=;` */
const SAYS = /^sep=(.)\n/i;

/**
 * The cells of what was pasted or read from a file. Empty rows stay, so that the number of a row is the one the
 * person sees in Excel.
 */
export function readTable(raw: string): string[][] {
  const text = raw.replace(UNSEEN, '').replace(/\r\n?/g, '\n');
  const said = SAYS.exec(text)?.[1];
  const body = said ? text.replace(SAYS, '\n') : text;
  const rows = split(body, said ?? separatorOf(body.split('\n')));
  while (rows.length > 0 && rows.at(-1)?.every((c) => !c)) rows.pop();
  return rows;
}
