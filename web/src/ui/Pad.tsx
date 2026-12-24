import { useState, type KeyboardEvent } from 'react';
import { Icon } from './Icon.tsx';

const DIGITS = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

interface KeypadProps {
  label: string;
  extra?: string;
  disabled?: boolean;
  onKey: (key: string) => void;
  onErase: () => void;
}
/** Phone order in both directions of writing. The keys of a real keyboard work too while the focus is on it. */
function Keypad({ label, extra, disabled, onKey, onErase }: KeypadProps) {
  const typed = (e: KeyboardEvent) => {
    if (e.key === 'Backspace') onErase();
    else if (/^\d$/.test(e.key) || (e.key === '.' && extra === '.')) onKey(e.key);
  };
  const key = (k: string) => (
    <button
      key={k}
      type="button"
      className="mh-pad__key"
      disabled={disabled}
      onKeyDown={typed}
      onClick={() => onKey(k)}
    >
      {k}
    </button>
  );
  return (
    <fieldset aria-label={label} dir="ltr" className="mh-pad">
      {DIGITS.map(key)}
      {extra ? key(extra) : <span />}
      {key('0')}
      <button
        type="button"
        className="mh-pad__key"
        aria-label="امحي"
        disabled={disabled}
        onKeyDown={typed}
        onClick={onErase}
      >
        <Icon name="erase" size={30} />
      </button>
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
}
export function NumberPad({ label, value, onChange, extra }: NumberPadProps) {
  return (
    <Keypad
      label={label}
      extra={extra}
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
  disabled?: boolean;
}
/** For a dark ground (`--ink`). */
export function PinPad({ onDone, message, disabled }: PinPadProps) {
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
        onKey={add}
        onErase={() => setPin((p) => p.slice(0, -1))}
      />
      <p role="alert" className="mh-pin__message">
        {message}
      </p>
    </div>
  );
}
