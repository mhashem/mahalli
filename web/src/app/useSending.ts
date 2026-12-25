import { useEffect, useRef, useState } from 'react';
import { ApiError } from '../data/errors.ts';

export interface Sending<A extends unknown[]> {
  /** Does nothing while the last one is on its way: two taps are one payment. */
  run: (...args: A) => void;
  busy: boolean;
  /** Of the last try */
  error: ApiError | null;
}

/** For a button that changes something: `useSending(async () => { put(await send('POST', …)); onClose(); })`. */
export function useSending<A extends unknown[]>(act: (...args: A) => Promise<void>): Sending<A> {
  const going = useRef(false);
  const [state, setState] = useState<{ busy: boolean; error: ApiError | null }>({ busy: false, error: null });
  const latest = useRef(act);
  useEffect(() => void (latest.current = act));
  const run = (...args: A) => {
    if (going.current) return;
    going.current = true;
    setState({ busy: true, error: null });
    const end = (error: ApiError | null) => {
      going.current = false;
      setState({ busy: false, error });
    };
    latest.current(...args).then(
      () => end(null),
      (e: unknown) => {
        end(e instanceof ApiError ? e : null);
        if (!(e instanceof ApiError)) throw e; // a mistake of ours: the console must see it
      },
    );
  };
  return { ...state, run };
}
