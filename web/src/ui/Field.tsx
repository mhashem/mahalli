import { useId, useRef, type InputHTMLAttributes } from 'react';
import { useAutoFocus } from './useAutoFocus.ts';

interface TextInput extends Omit<InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'autoFocus'> {
  label: string;
  value: string;
  onChange: (text: string) => void;
  /** The focus from the start. React's `autoFocus` does not work in a `Sheet`. */
  focusHere?: boolean;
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
export function Field({ label, onChange, hint, error, big, focusHere, ...rest }: FieldProps) {
  const input = useRef<HTMLInputElement>(null);
  useAutoFocus(input, focusHere);
  const id = useId();
  const note = error ?? hint;
  return (
    <div className="mh-field">
      <label htmlFor={id}>{label}</label>
      <input
        ref={input}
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
export function SearchField({ label, onChange, focusHere, ...rest }: TextInput) {
  const input = useRef<HTMLInputElement>(null);
  useAutoFocus(input, focusHere);
  return (
    <input
      ref={input}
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
