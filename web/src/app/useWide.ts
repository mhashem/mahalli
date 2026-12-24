import { useSyncExternalStore } from 'react';

/** The same line as in the CSS: under 820 px a screen is one column. */
const WIDE = '(min-width: 820px)';
const listen = (changed: () => void) => {
  const query = matchMedia(WIDE);
  query.addEventListener('change', changed);
  return () => query.removeEventListener('change', changed);
};
/** For what is another thing on a phone, not the same thing in another place: a list where a table was. */
export const useWide = (): boolean => useSyncExternalStore(listen, () => matchMedia(WIDE).matches);
