import { useMemo } from 'react';
import { useTill } from '../../app/useTill.ts';

/** Gives a person's name. Someone who was turned off is not in the list any more, but their sales are. */
export function useNames(): (userId: string) => string {
  const { people } = useTill();
  return useMemo(() => {
    const names = new Map(people.map((p) => [p.id, p.name]));
    return (id) => names.get(id) ?? 'موظف قديم';
  }, [people]);
}
