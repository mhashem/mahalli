import { useSyncExternalStore } from 'react';

const query = () => matchMedia('(min-width: 820px)');
const listen = (changed: () => void) => {
  const watched = query();
  watched.addEventListener('change', changed);
  return () => watched.removeEventListener('change', changed);
};
/** Room for a table and two things side by side. Under it, a list of rows. For what CSS alone cannot do. */
export const useWide = (): boolean => useSyncExternalStore(listen, () => query().matches);
