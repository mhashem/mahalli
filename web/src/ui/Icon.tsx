import { PATHS, type IconName } from './icons.ts';

/** The design draws big icons with a thinner line, so they weigh the same. */
const weight = (size: number) => (size > 60 ? 1.4 : size > 40 ? 1.6 : 1.9);

/** Never alone: every icon has a word next to it, or the button has an `aria-label`. */
export function Icon({ name, size = 26 }: { name: IconName; size?: number }) {
  return (
    <svg
      className="mh-icon"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      strokeWidth={weight(size)}
      aria-hidden="true"
    >
      <path d={PATHS[name]} />
    </svg>
  );
}

/** The green mark of a finished sale. */
export function DoneMark({ size = 64 }: { size?: number }) {
  return (
    <svg viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      <circle cx="32" cy="32" r="32" fill="var(--ok)" />
      <path
        d="M18 33l10 10 19-21"
        fill="none"
        stroke="var(--on-ink)"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function Logo({ size = 84 }: { size?: number }) {
  return <img className="mh-logo" src="/app-icon.svg" alt="محلّي" width={size} height={size} />;
}
