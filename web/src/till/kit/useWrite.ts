import { useCallback, useRef } from 'react';
import { useToast } from '../../app/ToastHost.tsx';
import { useTill } from '../../app/useTill.ts';
import type { Body, ShopEvent } from '../../domain/events.ts';

type Writable = Exclude<Body, { type: 'undone' }>;
const words = (e: unknown) => (e instanceof Error ? e.message : String(e));
const TOO_LATE = 'صار في شي بعدها، وما بقى فينا نتراجع عنها.';

export interface Write {
  /**
   * Writes one thing, says it and offers to take it back. Null when it was not written; the person was told.
   * `first` is written with it and stays when it is taken back: a customer whose debt was a mistake.
   */
  write: (body: Writable, said: string, first?: readonly Writable[]) => Promise<ShopEvent | null>;
  /** The same for things that belong together. `back` gives what undoes them at the moment it is asked for. */
  writeAll: (bodies: readonly Writable[], said: string, back: () => readonly Writable[]) => Promise<boolean>;
}

/** What every screen but the sale does after a tap. A second tap while the first is on its way does nothing. */
export function useWrite(): Write {
  const { record, recordAll, undo } = useTill();
  const say = useToast();
  const writing = useRef(false);
  const once = useCallback(
    async <T>(work: () => Promise<T>): Promise<T | null> => {
      if (writing.current) return null;
      writing.current = true;
      try {
        return await work();
      } catch (e) {
        say(words(e));
        return null;
      } finally {
        writing.current = false;
      }
    },
    [say],
  );
  const write = useCallback<Write['write']>(
    (body, said, first = []) =>
      once(async () => {
        const event = first.length ? (await recordAll([...first, body])).at(-1) : await record(body);
        if (!event) return null;
        const takeBack = async () => {
          if (!(await undo(event.id))) say(TOO_LATE);
        };
        say(said, () => void once(takeBack));
        return event;
      }),
    [once, record, recordAll, undo, say],
  );
  const writeAll = useCallback<Write['writeAll']>(
    async (bodies, said, back) => {
      const done = await once(async () => {
        await recordAll(bodies);
        say(said, () => void once(() => recordAll(back())));
        return true;
      });
      return done === true;
    },
    [once, recordAll, say],
  );
  return { write, writeAll };
}
