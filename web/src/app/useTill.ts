import { useCallback, useEffect, useSyncExternalStore } from 'react';
import { Till, type TillView } from '../data/till.ts';
import { refusal } from '../domain/limits.ts';

export type TillActions = Pick<
  Till,
  'start' | 'record' | 'recordAll' | 'signIn' | 'signOut' | 'enroll' | 'syncNow'
> & {
  /** Takes back `undoable`. With an id, only when that is the one: a toast may outlive what it speaks of. */
  undo: (eventId?: string) => Promise<boolean>;
};

const TOO_BIG = 'في رقم أو اسم أكبر من اللازم. صغّره وجرّب كمان مرة.';

export interface Newest {
  /** `state` as it is now. For what a tap does: the screen may not have been drawn since the last event. */
  newest: () => TillView['state'];
}

let shared: Till | null = null;
/** One for the page, however many components ask. It goes on syncing when they are gone. */
const pageTill = (): Till => (shared ??= new Till());

/** The till for the screens: what there is to show, and what a person can do. See docs/till-data.md. */
export function useTill(till: Till = pageTill()): TillView & TillActions & Newest {
  const view = useSyncExternalStore(till.subscribe, () => till.view);
  useEffect(() => void till.start().catch(() => {}), [till]); // `view.problem` says what went wrong
  const { start, signIn, signOut, enroll, syncNow } = till;
  const record = useCallback<Till['record']>(
    // the server would refuse it for ever, and then it never reaches the reports: the last net under every screen
    async (body) => (refusal(body) === null ? till.record(body) : Promise.reject(new Error(TOO_BIG))),
    [till],
  );
  const recordAll = useCallback<Till['recordAll']>(
    async (all) =>
      all.every((b) => refusal(b) === null) ? till.recordAll(all) : Promise.reject(new Error(TOO_BIG)),
    [till],
  );
  const undo = useCallback<TillActions['undo']>(
    async (id) => (id === undefined || till.view.undoable?.id === id ? till.undo() : false),
    [till],
  );
  const newest = useCallback(() => till.view.state, [till]);
  return { ...view, newest, start, record, recordAll, undo, signIn, signOut, enroll, syncNow };
}
