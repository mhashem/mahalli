import { useEffect, useEffectEvent } from 'react';

const SIGNS = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
const LOOK = 5000;

/** Calls `onIdle` once when nobody has touched the page for `ms`, also when the device slept in between. */
export function useIdle(ms: number, onIdle: () => void): void {
  const idle = useEffectEvent(onIdle);
  useEffect(() => {
    let last = Date.now();
    const touched = () => (last = Date.now());
    const check = () => {
      if (Date.now() - last >= ms) idle();
    };
    const stop = new AbortController();
    for (const sign of SIGNS)
      addEventListener(sign, touched, { signal: stop.signal, capture: true, passive: true });
    document.addEventListener('visibilitychange', check, stop);
    const timer = setInterval(check, Math.min(LOOK, ms));
    return () => {
      stop.abort();
      clearInterval(timer);
    };
  }, [ms]);
}
