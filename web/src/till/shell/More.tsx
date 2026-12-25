import { go } from '../../app/router.tsx';
import { Icon } from '../../ui/index.ts';
import { pathOf, type Screen } from '../screens.ts';

/** On a phone: the screens that have no place at the bottom. */
export function More({ screens }: { screens: readonly Screen[] }) {
  return (
    <div className="more">
      {screens.map((s) => (
        <button key={s.id} type="button" onClick={() => go(pathOf(s.id), { replace: true })}>
          <Icon name={s.icon} size={34} />
          {s.name}
        </button>
      ))}
    </div>
  );
}
