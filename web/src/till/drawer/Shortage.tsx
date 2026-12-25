import { useTill } from '../../app/useTill.ts';
import { lbp, usd, type Cash } from '../../domain/money.ts';
import { expected } from '../../domain/state.ts';
import { Money } from '../../ui/index.ts';
import { seesNumbers, shortage } from './count.ts';

/**
 * A word before saving when the notes that go out are more than the drawer has. It does not stop anyone: another till
 * may have the rest. Someone who counts blind would learn from it what must be there, so they do not see it.
 */
export function Shortage({ out }: { out: Cash }) {
  const { state, user } = useTill();
  if (!seesNumbers(user?.role ?? 'cashier', state.options)) return null;
  const { u, l } = shortage(expected(state.drawer), out);
  if (!u && !l) return null;
  return (
    <output className="short">
      ما في هالقدّ بالصندوق. ناقص <Money>{[u && usd(u), l && lbp(l)].filter(Boolean).join(' و')}</Money>
    </output>
  );
}
