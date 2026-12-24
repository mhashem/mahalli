export interface ChipsProps<T extends string | number> {
  label: string;
  options: readonly { id: T; label: string }[];
  value: T;
  onChange: (id: T) => void;
  /**
   * `scroll` one row that walks sideways on a phone, `wrap` more rows, `fill` more rows on a white card,
   * `equal` shares the width (discounts), `ink` shares it on a dark ground.
   */
  look?: 'scroll' | 'wrap' | 'fill' | 'equal' | 'ink';
}

/** One choice out of a few. One is always chosen. */
export function Chips<T extends string | number>({
  label,
  options,
  value,
  onChange,
  look = 'scroll',
}: ChipsProps<T>) {
  const wrap = look === 'fill' ? ' mh-chips--wrap' : '';
  return (
    <fieldset aria-label={label} className={`mh-chips mh-chips--${look}${wrap}`}>
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          className="mh-chip"
          aria-pressed={o.id === value}
          onClick={() => onChange(o.id)}
        >
          {o.label}
        </button>
      ))}
    </fieldset>
  );
}
