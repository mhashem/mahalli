import { useCallback } from 'react';
import { useToast } from '../../app/ToastHost.tsx';
import { useTill } from '../../app/useTill.ts';
import { useWrite } from '../kit/useWrite.ts';
import type { ItemBody } from './form.ts';
import { reversal } from './reversal.ts';

/** Writes what changed about goods, one thing or a thousand, with one way to take all of it back. */
export function useGoods(): (bodies: readonly ItemBody[], said: string) => Promise<boolean> {
  const { newest } = useTill();
  const say = useToast();
  const { write, writeAll } = useWrite();
  return useCallback(
    async (bodies, said) => {
      const [first, ...others] = bodies;
      if (!first) {
        say('ما تغيّر شي');
        return true;
      }
      if (others.length === 0) return (await write(first, said)) !== null;
      const before = newest().items;
      return writeAll(bodies, said, () => reversal(bodies, before, newest().items));
    },
    [newest, say, write, writeAll],
  );
}
