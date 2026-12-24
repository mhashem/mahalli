import { Icon } from './Icon.tsx';
import type { IconName } from './icons.ts';

export interface NavItem<T extends string> {
  id: T;
  label: string;
  icon: IconName;
  /** How many wait there. Nothing at zero. */
  count?: number;
}
export interface NavProps<T extends string> {
  items: readonly NavItem<T>[];
  /** Where we are. `more` is the page behind «المزيد». */
  current: T | 'more';
  onGo: (id: T | 'more') => void;
  /** At most 4 that stay at the bottom of a phone; the rest go behind «المزيد». Without it all of them stay. */
  phone?: readonly T[];
  /** The name of the door. With it the words stand next to the icons on a big screen, as in the admin. */
  title?: string;
}

/** On the right on a big screen, at the bottom under 820 px. Put it first in a `<div className="mh-app">`. */
export function Nav<T extends string>({ items, current, onGo, phone, title }: NavProps<T>) {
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
      {!!i.count && <b className="mh-nav__count">{i.count}</b>}
    </button>
  );
  return (
    <nav
      aria-label={title ? `أقسام ${title}` : 'الأقسام'}
      className={title ? 'mh-nav mh-nav--wide' : 'mh-nav'}
    >
      {title && <p className="mh-nav__title">{title}</p>}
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
