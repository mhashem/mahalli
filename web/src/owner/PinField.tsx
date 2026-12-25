import { parseNumber } from '../domain/money.ts';
import { Field } from '../ui/index.ts';

/** Four digits, Arabic ones too, as the server takes them */
export const isPin = (typed: string): boolean =>
  [...typed.trim()].length === 4 && !/[.,٫٬]/.test(typed) && parseNumber(typed) !== null;

interface PinFieldProps {
  label?: string;
  hint?: string;
  value: string;
  onChange: (pin: string) => void;
  /** They tried to go on: say what is missing */
  checked: boolean;
  focusHere?: boolean;
}
/** It is shown as it is typed: the owner picks it here and tells it to someone. */
export const PinField = ({
  label = 'الرقم السرّي',
  hint = '4 أرقام، بيكتبها ليفوت عالكاسة',
  value,
  onChange,
  checked,
  focusHere,
}: PinFieldProps) => (
  <Field
    label={label}
    hint={hint}
    inputMode="numeric"
    maxLength={4}
    big
    focusHere={focusHere}
    value={value}
    onChange={onChange}
    error={checked && !isPin(value) ? 'لازم يكون 4 أرقام' : undefined}
  />
);
