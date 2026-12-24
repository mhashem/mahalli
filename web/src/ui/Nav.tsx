import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';

export interface NavItem<T extends string> {
  id: T;
  label: string;
  icon: IconName;
}
export interface NavProps<T extends string> {
  items: readonly NavItem<T>[];
  /** Where we are. `more` is the page behind «المزيد». */
  current: T | 'more';
  onGo: (id: T | 'more') => void;
  /** At most 4 that stay at the bottom of a phone; the rest go behind «المزيد». Without it all of them stay. */
  phone?: readonly T[];
}

/** On the right on a big screen, at the bottom under 820 px. Put it first in a `<div className="mh-app">`. */
export function Nav<T extends string>({ items, current, onGo, phone }: NavProps<T>) {
  const rest = items.filter((i) => phone && !phone.includes(i.id));
  const button = (i: NavItem<T | 'more'>, on: boolean, name?: string) => (
    <button
      key={i.id}
      type="button"
      className={name}
      aria-current={on ? 'page' : undefined}
      onClick={() => onGo(i.id)}
    >
      <Icon name={i.icon} />
      {i.label}
    </button>
  );
  return (
    <nav aria-label="الأقسام" className="mh-nav">
      {items.map((i) => button(i, i.id === current, rest.includes(i) ? 'mh-nav__rest' : undefined))}
      {rest.length > 0 &&
        button(
          { id: 'more', label: 'المزيد', icon: 'more' },
          current === 'more' || rest.some((i) => i.id === current),
          'mh-nav__more',
        )}
    </nav>
  );
}
