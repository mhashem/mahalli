/** An invoice's number as an EAN-13, the one code every shop's scanner reads without being set up. */
const L = [
  '0001101',
  '0011001',
  '0010011',
  '0111101',
  '0100011',
  '0110001',
  '0101111',
  '0111011',
  '0110111',
  '0001011',
];
const flip = (bits: string) => bits.replace(/./g, (b) => (b === '0' ? '1' : '0'));
const mirror = (bits: string) => Array.from(bits).toReversed().join('');
const R = L.map(flip);
const G = R.map(mirror);
/** Which of the first six digits are written with G. That is how the 13th digit gets in. */
const SHAPE = [
  'LLLLLL',
  'LLGLGG',
  'LLGGLG',
  'LLGGGL',
  'LGLLGG',
  'LGGLLG',
  'LGGGLL',
  'LGLGLG',
  'LGLGGL',
  'LGGLGL',
];

const digits = (text: string) => Array.from(text, Number);
const checkDigit = (twelve: string): number =>
  (10 - (digits(twelve).reduce((t, d, i) => t + d * (i % 2 ? 3 : 1), 0) % 10)) % 10;

/** Numbers that begin with 29 are for use inside a shop, so no goods can have the same. */
const OURS = '29';
export function invoiceCode(no: number): string {
  const twelve = OURS + String(no).padStart(10, '0');
  return twelve + checkDigit(twelve);
}
/** The invoice's number out of a code that was scanned, or null when it is not one of ours. */
export function invoiceOf(code: string): number | null {
  if (!/^29\d{11}$/.test(code) || checkDigit(code.slice(0, 12)) !== Number(code[12])) return null;
  return Number(code.slice(2, 12));
}

/** 95 bars and spaces: `1` is black. */
export function ean13(code: string): string {
  const [first = 0, ...rest] = digits(code);
  const shape = SHAPE[first] ?? '';
  const left = rest.slice(0, 6).map((d, i) => (shape[i] === 'G' ? G : L)[d]);
  const right = rest.slice(6).map((d) => R[d]);
  return ['101', ...left, '01010', ...right, '101'].join('');
}
/** The black bars as one SVG path, a unit wide each and `height` high. */
export const barsPath = (bits: string, height: number): string =>
  Array.from(bits.matchAll(/1+/g), (m) => `M${m.index} 0h${m[0].length}v${height}h-${m[0].length}z`).join('');
