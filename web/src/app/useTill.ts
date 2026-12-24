import { useEffect, useSyncExternalStore } from 'react';
import { Till, type TillView } from '../data/till.ts';

export type TillActions = Pick<Till, 'record' | 'undo' | 'signIn' | 'signOut' | 'enroll' | 'syncNow'>;

let shared: Till | null = null;
/** One for the page, however many components ask. It goes on syncing when they are gone. */
const pageTill = (): Till => (shared ??= new Till());

/** The till for the screens: what there is to show, and what a person can do. See docs/till-data.md. */
export function useTill(till: Till = pageTill()): TillView & TillActions {
  const view = useSyncExternalStore(till.subscribe, () => till.view);
  useEffect(() => void till.start().catch(() => {}), [till]); // `view.problem` says what went wrong
  const { record, undo, signIn, signOut, enroll, syncNow } = till;
  return { ...view, record, undo, signIn, signOut, enroll, syncNow };
}
