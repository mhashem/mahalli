import { useId, type InputHTMLAttributes } from 'react';

interface TextInput extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value'> {
  label: string;
  value: string;
  onChange: (text: string) => void;
}
export interface FieldProps extends TextInput {
  /** A line of help under the box */
  hint?: string;
  /** What to do about it, not what is wrong: «اكتب السعر» */
  error?: string;
  /** For the one number a screen is about: the rate, the count */
  big?: boolean;
}

/** Use `inputMode="decimal"` for money and `"numeric"` for a count, so a phone shows the number keys. */
export function Field({ label, onChange, hint, error, big, ...rest }: FieldProps) {
  const id = useId();
  const note = error ?? hint;
  return (
    <div className="mh-field">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        autoComplete="off"
        className={big ? 'mh-input mh-input--big' : 'mh-input'}
        aria-invalid={error ? true : undefined}
        aria-describedby={note ? `${id}-note` : undefined}
        onChange={(e) => onChange(e.target.value)}
        {...rest}
      />
      {note && (
        <span id={`${id}-note`} className={`mh-field__note${error ? ' mh-field__note--error' : ''}`}>
          {note}
        </span>
      )}
    </div>
  );
}

/** The one input whose name is inside it. */
export function SearchField({ label, onChange, ...rest }: TextInput) {
  return (
    <input
      type="search"
      autoComplete="off"
      className="mh-input mh-search"
      aria-label={label}
      placeholder={label}
      onChange={(e) => onChange(e.target.value)}
      {...rest}
    />
  );
}
