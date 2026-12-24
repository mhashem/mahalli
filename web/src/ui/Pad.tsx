import { useEffect, useEffectEvent, useRef, useState } from 'react';
import { Icon } from './Icon.tsx';
import { Tap } from './Tap.tsx';
import { useAutoFocus } from './useAutoFocus.ts';

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

/** What a real key writes on a pad: Arabic digits and points too, as `parseNumber` reads them. */
function written(e: KeyboardEvent): string {
  if (e.ctrlKey || e.metaKey || e.altKey) return '';
  if (e.key === '٫' || e.key === ',') return '.';
  return e.key
    .replace(/^[٠-٩]$/, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/^[۰-۹]$/, (d) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)));
}

interface KeypadProps {
  label: string;
  extra?: string;
  disabled?: boolean;
  focusHere?: boolean;
  onKey: (key: string) => void;
  onErase: () => void;
}
/** Phone order in both directions of writing. A real keyboard works too while the focus is on it. */
function Keypad({ label, extra, disabled, focusHere, onKey, onErase }: KeypadProps) {
  const pad = useRef<HTMLFieldSetElement>(null);
  useAutoFocus(pad, focusHere);
  const typed = useEffectEvent((e: KeyboardEvent) => {
    const key = written(e);
    const digit = /^\d$/.test(key) || (key === '.' && extra === '.');
    if (!digit && key !== 'Backspace') return;
    // off the key it was on: an Enter after typing must not press that key
    pad.current?.focus();
    if (disabled) return;
    if (digit) onKey(key);
    else onErase();
  });
  useEffect(() => {
    const listen = (e: KeyboardEvent) => typed(e);
    const box = pad.current;
    box?.addEventListener('keydown', listen);
    return () => box?.removeEventListener('keydown', listen);
  }, []);
  const key = (k: string) => (
    <Tap key={k} className="mh-pad__key" off={disabled} onTap={() => onKey(k)}>
      {k}
    </Tap>
  );
  return (
    <fieldset ref={pad} tabIndex={-1} aria-label={label} dir="ltr" className="mh-pad">
      {DIGITS.map(key)}
      {extra ? key(extra) : <span />}
      {key('0')}
      <Tap className="mh-pad__key" aria-label="امحي" off={disabled} onTap={onErase}>
        <Icon name="erase" size={30} />
      </Tap>
    </fieldset>
  );
}

const LONGEST = 12;
/** What the number is after one more key. A key that would make it wrong changes nothing. */
function press(value: string, key: string): string {
  if (key === '.') return value.includes('.') ? value : `${value || '0'}.`;
  const next = (value + key).replace(/^0+(?=\d)/, '');
  return next.length > LONGEST || /\.\d{3}/.test(next) ? value : next;
}

export interface NumberPadProps {
  label: string;
  value: string;
  onChange: (value: string) => void;
  /** `.` for dollars, `000` for lira, nothing for a count */
  extra?: '.' | '000';
  /** The keyboard types here from the start */
  focusHere?: boolean;
}
export function NumberPad({ label, value, onChange, extra, focusHere }: NumberPadProps) {
  return (
    <Keypad
      label={label}
      extra={extra}
      focusHere={focusHere}
      onKey={(k) => onChange(press(value, k))}
      onErase={() => onChange(value.slice(0, -1))}
    />
  );
}

const PIN = 4;
export interface PinPadProps {
  /** Called with the 4 digits. The pad empties itself for the next try. */
  onDone: (pin: string) => void;
  /** «الرقم غلط، جرّب مرة تانية» */
  message?: string;
  /** While the PIN is checked, or for the wait after wrong ones */
  disabled?: boolean;
  /** The keyboard types here from the start */
  focusHere?: boolean;
}
/** For a dark ground (`--ink`). */
export function PinPad({ onDone, message, disabled, focusHere }: PinPadProps) {
  const [pin, setPin] = useState('');
  const add = (k: string) => {
    const next = pin + k;
    setPin(next.length < PIN ? next : '');
    if (next.length === PIN) onDone(next);
  };
  return (
    <div className="mh-pin">
      <output dir="ltr" className="mh-pin__dots">
        <span className="mh-hidden" dir="rtl">{`انكتب ${pin.length} من ${PIN}`}</span>
        {Array.from({ length: PIN }, (_, i) => (
          <i key={i} className={i < pin.length ? 'full' : undefined} />
        ))}
      </output>
      <Keypad
        label="الرقم السري"
        disabled={disabled}
        focusHere={focusHere}
        onKey={add}
        onErase={() => setPin((p) => p.slice(0, -1))}
      />
      <p role="alert" className="mh-pin__message">
        {message}
      </p>
    </div>
  );
}
