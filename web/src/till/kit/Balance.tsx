import { useTill } from '../../app/useTill.ts';
import { Both } from './Both.tsx';

/**
 * What a customer owes, in lira at today's rate. Below zero it is the shop that owes, and that is said in words:
 * nobody reads a minus so.
 */
export function Balance({ of }: { of: number }) {
  const { rate } = useTill().state;
  if (of >= 0) return <Both cents={of} rate={rate} />;
  return (
    <>
      إلو عنّا <Both cents={-of} rate={rate} />
    </>
  );
}
