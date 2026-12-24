import { Suspense, useSyncExternalStore, type ComponentType } from 'react';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { Splash } from './Splash.tsx';

const listen = (changed: () => void) => {
  addEventListener('popstate', changed);
  return () => removeEventListener('popstate', changed);
};
/** The path in the address bar, kept up to date. */
export const usePath = (): string => useSyncExternalStore(listen, () => location.pathname);

/** Goes to another path without loading the page. `replace` leaves no way back, as after a sign in. */
export function go(path: string, { replace = false } = {}): void {
  if (replace) history.replaceState(null, '', path);
  else history.pushState(null, '', path);
  dispatchEvent(new PopStateEvent('popstate'));
}

export interface Door {
  /** `/owner` takes `/owner/anything` too. `/` takes what no other door does. */
  path: string;
  screen: ComponentType;
}
const opens = (door: Door, path: string) => path === door.path || path.startsWith(`${door.path}/`);

/** Shows the door of the current path. The doors come from `main.tsx`, because `app` may not know the screens. */
export function Router({ doors }: { doors: readonly Door[] }) {
  const path = usePath();
  const door = doors.find((d) => opens(d, path)) ?? doors.find((d) => d.path === '/');
  if (!door) return null;
  return (
    <ErrorBoundary key={door.path}>
      <Suspense fallback={<Splash />}>
        <door.screen />
      </Suspense>
    </ErrorBoundary>
  );
}
