import { useEffect, useState } from 'react';
import { watchVersion } from '../data/new-version.ts';

/** Null, or the function that moves to the waiting version by reloading this page. Offer it; never call it alone. */
export function useNewVersion(): (() => void) | null {
  const [move, setMove] = useState<(() => void) | null>(null);
  useEffect(() => void watchVersion((f) => setMove(() => f)), []);
  return move;
}
