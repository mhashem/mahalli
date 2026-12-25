import { Suspense, useMemo, useSyncExternalStore, type ComponentType } from 'react';
import { ErrorBoundary } from './ErrorBoundary.tsx';
import { Splash } from './Splash.tsx';

const listen = (changed: () => void) => {
  addEventListener('popstate', changed);
  return () => removeEventListener('popstate', changed);
};
/** The path in the address bar, kept up to date. */
export const usePath = (): string => useSyncExternalStore(listen, () => location.pathname);

export interface Place {
  /** `/admin/accounts/7` inside `/admin` is `['accounts', '7']`; the door itself is `[]` */
  parts: string[];
  query: URLSearchParams;
}
/** Where we are inside a door. A search or a filter belongs in the query, so that going back finds it again. */
export function usePlace(door: string): Place {
  const path = usePath();
  const search = useSyncExternalStore(listen, () => location.search);
  return useMemo(() => {
    const parts = path.slice(door.length).split('/').filter(Boolean);
    return { parts, query: new URLSearchParams(search) };
  }, [door, path, search]);
}

/** Goes to another path, with its query if it has one, without loading the page. `replace` leaves no way back, as after a sign in. */
export function go(path: string, { replace = false } = {}): void {
  if (replace)
    history.replaceState(history.state, '', path); // what is open stays so (`useBack`)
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
