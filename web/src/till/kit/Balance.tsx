import { usd } from '../../domain/money.ts';
import { Money } from '../../ui/index.ts';

/** What a customer owes. Below zero it is the shop that owes, and that is said in words: nobody reads a minus so. */
export function Balance({ of }: { of: number }) {
  if (of >= 0) return <Money>{usd(of)}</Money>;
  return (
    <>
      إلو عنّا <Money>{usd(-of)}</Money>
    </>
  );
}
