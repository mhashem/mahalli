import { Suspense } from 'react';
import { ErrorBoundary } from '../../app/ErrorBoundary.tsx';
import { go, usePath } from '../../app/router.tsx';
import { useClock } from '../../app/useClock.ts';
import { useIdle } from '../../app/useIdle.ts';
import { useTill } from '../../app/useTill.ts';
import type { User } from '../../domain/events.ts';
import { AlertRow, Nav } from '../../ui/index.ts';
import type { Enrolling } from '../enter/useEnroll.ts';
import { behindMore, pathOf, screensOf, stayOnPhone, SCREENS, type Screen, type Shown } from '../screens.ts';
import { lockMinutes } from '../settings.ts';
import { Head } from './Head.tsx';
import { More } from './More.tsx';

function WrongClock({ ahead }: { ahead: number }) {
  if (ahead === 0) return null;
  const minutes = Math.round(Math.abs(ahead) / 60_000);
  const much = minutes < 120 ? `${minutes} دقيقة` : `${Math.round(minutes / 60)} ساعة`;
  return (
    <div role="alert" className="shell__alert">
      <AlertRow
        tone="debt"
        title={`ساعة الجهاز ${ahead > 0 ? 'سابقة' : 'مأخّرة'} ${much}`}
        reason="زبّطها من إعدادات الجهاز، لتطلع البيعات بوقتها. البيع ماشي."
      />
    </div>
  );
}

/** Which screens there are for this person, and which one the address asks for. */
function where(shown: Shown[], path: string) {
  const stay = stayOnPhone(shown);
  const rest = behindMore(shown);
  const more = path === pathOf('more') && rest.length > 0;
  const asked = shown.find((s) => pathOf(s.id) === path) ?? shown[0];
  return { shown, stay, rest, current: more ? null : asked };
}

export interface ShellProps {
  user: User;
  enrolling: Enrolling;
  /** Only a test gives others */
  screens?: readonly Screen[];
}
/** The frame around every screen: navigation, who works, the connection and the lock. */
export function Shell({ user, enrolling, screens = SCREENS }: ShellProps) {
  const { connection, signOut } = useTill();
  const ahead = useClock(connection.status === 'online');
  useIdle(lockMinutes() * 60_000, signOut);
  const path = usePath();
  const { shown, stay, rest, current } = where(screensOf(user.role, screens), path);
  const id = current?.id ?? 'more';
  return (
    <div className="mh-app">
      <Nav
        items={shown.map(({ id: to, name, icon }) => ({ id: to, label: name, icon }))}
        current={id}
        onGo={(to) => go(pathOf(to), { replace: true })}
        phone={stay}
      />
      <div className="shell">
        <Head title={current?.name ?? 'المزيد'} selling={id === 'sell'} enrolling={enrolling} />
        <WrongClock ahead={ahead} />
        <main className="shell__screen">
          <ErrorBoundary key={id}>
            <Suspense>{current ? <current.show /> : <More screens={rest} />}</Suspense>
          </ErrorBoundary>
        </main>
      </div>
    </div>
  );
}
