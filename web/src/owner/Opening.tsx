import { parseCents, parseNumber } from '../domain/money.ts';
import { Field } from '../ui/index.ts';

/** What a new branch begins with, as typed: the rate, and what is in its drawer. */
export interface Opening {
  rate: string;
  dollars: string;
  lira: string;
}
export const startOpening: Opening = { rate: '89,500', dollars: '', lira: '' };
export type Wrong = Partial<Record<keyof Opening, string>>;

const whole = (typed: string) => {
  const n = parseNumber(typed);
  return n !== null && Number.isInteger(n) ? n : null;
};
/** An empty drawer may stay empty. */
const orNone = (typed: string, read: (t: string) => number | null) => (typed.trim() ? read(typed) : 0);

export function openingOf(typed: Opening) {
  const rate = whole(typed.rate) || null;
  const openU = orNone(typed.dollars, parseCents);
  const openL = orNone(typed.lira, whole);
  const wrong: Wrong = {
    ...(rate === null && { rate: 'اكتب قدّيش الدولار، متل 89,500' }),
    ...(openU === null && { dollars: 'اكتب رقم، أو تركها فاضية' }),
    ...(openL === null && { lira: 'اكتب رقم، أو تركها فاضية' }),
  };
  return { wrong, values: { rate: rate ?? 0, openU: openU ?? 0, openL: openL ?? 0 } };
}

interface OpeningFieldsProps {
  value: Opening;
  onChange: (change: Partial<Opening>) => void;
  wrong: Wrong;
}
export const OpeningFields = ({ value, onChange, wrong }: OpeningFieldsProps) => (
  <>
    <Field
      label="سعر الدولار بالليرة"
      hint="بتغيّرو عالكاسة أيمتى ما بدك"
      inputMode="numeric"
      big
      value={value.rate}
      onChange={(rate) => onChange({ rate })}
      error={wrong.rate}
    />
    <Field
      label="كم دولار بالدرج هلّق؟"
      hint="إذا فاضي، تركها فاضية"
      inputMode="decimal"
      value={value.dollars}
      onChange={(dollars) => onChange({ dollars })}
      error={wrong.dollars}
    />
    <Field
      label="كم ليرة بالدرج هلّق؟"
      inputMode="numeric"
      value={value.lira}
      onChange={(lira) => onChange({ lira })}
      error={wrong.lira}
    />
  </>
);
