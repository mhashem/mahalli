import { useId, useRef, type ClipboardEventHandler, type InputHTMLAttributes } from 'react';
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

export interface TextAreaProps {
  label: string;
  value: string;
  onChange: (text: string) => void;
  onPaste?: ClipboardEventHandler<HTMLTextAreaElement>;
}
/** For a text of many lines, such as a list out of another program. */
export function TextArea({ label, onChange, ...rest }: TextAreaProps) {
  const id = useId();
  return (
    <div className="mh-field">
      <label htmlFor={id}>{label}</label>
      <textarea
        id={id}
        rows={6}
        className="mh-input mh-input--area"
        onChange={(e) => onChange(e.target.value)}
        {...rest}
      />
    </div>
  );
}

export interface SelectProps<T extends string> {
  label: string;
  hint?: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
}
/** One choice out of too many for `Chips`. */
export function Select<T extends string>({ label, hint, options, value, onChange }: SelectProps<T>) {
  const id = useId();
  const chosen = (text: string) => options.find((o) => o.id === text)?.id ?? value;
  return (
    <div className="mh-field">
      <label htmlFor={id}>{label}</label>
      <select
        id={id}
        className="mh-input"
        aria-describedby={hint ? `${id}-note` : undefined}
        value={value}
        onChange={(e) => onChange(chosen(e.target.value))}
      >
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
      {hint && (
        <span id={`${id}-note`} className="mh-field__note">
          {hint}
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
