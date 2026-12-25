import { useState, type ReactNode } from 'react';
import { Button } from '../../ui/index.ts';

/** The first rows of a list that can be very long, and a button for the next ones. */
export function useMore<T>(rows: readonly T[], step = 100): { shown: readonly T[]; more: ReactNode } {
  const [count, setCount] = useState(step);
  const more = rows.length > count && (
    <Button kind="link" wide onClick={() => setCount(count + step)}>
      شوف كمان
    </Button>
  );
  return { shown: rows.slice(0, count), more };
}
