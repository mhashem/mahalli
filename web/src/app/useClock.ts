import { useEffect, useState } from 'react';
import { clockAhead } from '../data/clock.ts';

const WRONG = 3 * 60_000;
const AGAIN = 15 * 60_000;

/** How far the device's clock is wrong, in milliseconds, or 0 while it is right enough. Asks when `online` turns true. */
export function useClock(online: boolean): number {
  const [ahead, setAhead] = useState(0);
  useEffect(() => {
    if (!online) return;
    let gone = false;
    const ask = async () => {
      const ms = await clockAhead();
      if (!gone && ms !== null) setAhead(Math.abs(ms) >= WRONG ? ms : 0);
    };
    const shown = () => {
      if (document.visibilityState === 'visible') void ask();
    };
    void ask();
    const timer = setInterval(ask, AGAIN);
    document.addEventListener('visibilitychange', shown); // back from the device's settings
    return () => {
      gone = true;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', shown);
    };
  }, [online]);
  return ahead;
}
