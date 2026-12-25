/** Numbers and times as people say them. */

/** How a thing is said: none of it, one, two, a few (3 to 10), and more than that. */
type Forms = readonly [none: string, one: string, two: string, few: string, many: string];
export const WORDS = {
  branch: ['ولا فرع', 'فرع واحد', 'فرعين', 'فروع', 'فرع'],
  person: ['ولا شخص', 'شخص واحد', 'شخصين', 'أشخاص', 'شخص'],
  minute: ['هلّق', 'دقيقة', 'دقيقتين', 'دقايق', 'دقيقة'],
  hour: ['هلّق', 'ساعة', 'ساعتين', 'ساعات', 'ساعة'],
  day: ['اليوم', 'يوم', 'يومين', 'أيام', 'يوم'],
  month: ['ولا شهر', 'شهر', 'شهرين', 'شهور', 'شهر'],
} satisfies Record<string, Forms>;

export function counted(n: number, [none, one, two, few, many]: Forms): string {
  if (n < 3) return [none, one, two][n] ?? none;
  const last = n % 100;
  return `${n.toLocaleString('en-US')} ${last >= 3 && last <= 10 ? few : many}`;
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** «من 5 ساعات» */
export function ago(at: number, now = Date.now()): string {
  const passed = now - at;
  if (passed < MINUTE) return 'هلّق';
  const [unit, words] =
    passed < HOUR ? [MINUTE, WORDS.minute] : passed < 2 * DAY ? [HOUR, WORDS.hour] : [DAY, WORDS.day];
  return `من ${counted(Math.floor(passed / unit), words)}`;
}

/** Whole days left, the last one counted. Zero or less when it is over. */
export const daysUntil = (at: number, now = Date.now()): number => {
  return Math.ceil((at - now) / DAY) || 0; // and not -0
};

const two = (n: number) => String(n).padStart(2, '0');
/** 9/4/2026, on this computer's calendar */
export function date(at: number): string {
  const d = new Date(at);
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`;
}
export function time(at: number): string {
  const d = new Date(at);
  return `${two(d.getHours())}:${two(d.getMinutes())}`;
}
