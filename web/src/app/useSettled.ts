import { useEffect, useState } from 'react';

const PAUSE = 200;
/** The value once it has stood still for a moment, so that a search does not ask at every letter. */
export function useSettled<T>(value: T): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(value), PAUSE);
    return () => clearTimeout(timer);
  }, [value]);
  return settled;
}
