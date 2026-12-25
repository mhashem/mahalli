import { useCallback, useEffect, useRef, useState } from 'react';
import type { ApiError } from '../data/errors.ts';
import { useSession } from './session.tsx';

export interface Fetched<T> {
  /** Null until the first answer */
  data: T | null;
  /** Of the last try. `data` may still be there, from before. */
  error: ApiError | null;
  /** An answer is on its way */
  busy: boolean;
  reload: () => void;
  /** Takes the answer of a change, when it is the same thing as this one */
  put: (data: T) => void;
}
/** The last answer, and what it answered */
interface Kept<T> {
  path: string;
  turn: number;
  data: T | null;
  error: ApiError | null;
}

/**
 * What `GET path` answers, asked again when the path changes. Then nothing of the old path is shown, unless
 * `keep`: a list may show its old rows until the new ones come.
 */
export function useFetch<T>(path: string, { keep = false } = {}): Fetched<T> {
  const { send } = useSession();
  const [turn, setTurn] = useState(0);
  const [kept, setKept] = useState<Kept<T>>({ path, turn: -1, data: null, error: null });
  const asking = useRef<{ stop: AbortController; path: string; turn: number }>(null);
  useEffect(() => {
    const stop = new AbortController();
    asking.current = { stop, path, turn };
    const finish = (end: (k: Kept<T>) => Kept<T>) => !stop.signal.aborted && setKept(end);
    send<T>('GET', path, undefined, stop.signal).then(
      (data) => finish(() => ({ path, turn, data, error: null })),
      (error: ApiError) => finish((k) => ({ path, turn, data: k.path === path ? k.data : null, error })),
    );
    return () => stop.abort();
  }, [send, path, turn]);
  const reload = useCallback(() => setTurn((n) => n + 1), []);
  const put = useCallback(
    (data: T) => {
      const now = asking.current;
      if (now?.path !== path) return; // the change was sent from another path, and we have moved on
      now.stop.abort(); // it may have been read before the change
      setKept({ path, turn: now.turn, data, error: null });
    },
    [path],
  );
  const same = kept.path === path;
  const busy = !same || kept.turn !== turn;
  return { data: same || keep ? kept.data : null, error: busy ? null : kept.error, busy, reload, put };
}

export interface Page<T> {
  items: T[];
  next: string | null;
}
export interface Paged<T> extends Omit<Fetched<T[]>, 'put'> {
  /** Null at the last page */
  more: (() => void) | null;
  moreBusy: boolean;
  moreError: ApiError | null;
}
interface Rest<T> extends Page<T> {
  /** The first page that these come after. When it is another one they are no longer true. */
  after: Page<T> | null;
  busy: boolean;
  error: ApiError | null;
}
const withCursor = (path: string, cursor: string) => {
  const [route, query] = path.split('?');
  const all = new URLSearchParams(query);
  all.set('cursor', cursor);
  return `${route}?${all}`;
};

/** A list that comes in pages (`{items, next}`). Show `<More of={list} />` under it. */
export function usePages<T>(path: string): Paged<T> {
  const { send } = useSession();
  const { data: first, error, busy, reload } = useFetch<Page<T>>(path, { keep: true });
  const none: Rest<T> = { after: first, items: [], next: first?.next ?? null, busy: false, error: null };
  const [kept, setKept] = useState<Rest<T>>(none);
  const rest = kept.after === first ? kept : none;
  const more = (cursor: string) => {
    const finish = (end: Partial<Rest<T>>) =>
      setKept((k) => (k.after === first ? { ...rest, busy: false, error: null, ...end } : k));
    setKept({ ...rest, busy: true, error: null });
    send<Page<T>>('GET', withCursor(path, cursor)).then(
      ({ items, next }) => finish({ items: [...rest.items, ...items], next }),
      (e: ApiError) => finish({ error: e }),
    );
  };
  const { next } = rest;
  return {
    data: first && [...first.items, ...rest.items],
    error,
    busy,
    reload,
    more: next === null ? null : () => more(next),
    moreBusy: rest.busy,
    moreError: rest.error,
  };
}
