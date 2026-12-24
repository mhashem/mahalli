import { useEffect, useState } from 'react';

const TICK = 30_000;
/** The time, for what is shown of "today". It moves on by itself, and at once when `changed` does. */
export function useNow(changed?: unknown): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const tick = () => setNow(Date.now());
    tick();
    const timer = setInterval(tick, TICK);
    return () => clearInterval(timer);
    // oxlint-disable-next-line react/exhaustive-effect-dependencies -- a sale just made is not after "now"
  }, [changed]);
  return now;
}
