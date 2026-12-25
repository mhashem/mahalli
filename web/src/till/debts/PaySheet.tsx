import { cash, usd, type Cash } from '../../domain/money.ts';
import { pay } from '../../domain/payment.ts';
import type { Customer } from '../../domain/state.ts';
import { Money } from '../../ui/index.ts';
import { Balance } from '../kit/Balance.tsx';
import { MoneySheet } from '../kit/MoneySheet.tsx';

/** What is left of the debt after these notes, or what goes back when they are more than it. */
function After({ owed, given, rate }: { owed: number; given: Cash | null; rate: number }) {
  const { amount, notes } = pay(owed, given ?? { u: 0, l: 0 }, rate);
  const back = cash({ u: notes.backU, l: notes.backL }, '');
  if (back)
    return (
      <output className="debts__after debts__after--back">
        أكتر من اللي عليه. رجّعلو <Money>{back}</Money>
      </output>
    );
  return (
    <output className="debts__after">
      {amount === owed ? (
        'هيك بيصير خالص'
      ) : (
        <>
          <span>{given ? 'بيبقى عليه' : 'عليه'}</span> <Balance of={owed - amount} />
        </>
      )}
    </output>
  );
}

export interface PaySheetProps {
  customer: Customer;
  rate: number;
  onPay: (paid: Cash) => void;
  onClose: () => void;
}
/** Notes that no key has: another amount, lira, or some of each. */
export function PaySheet({ customer, rate, onPay, onClose }: PaySheetProps) {
  return (
    <MoneySheet
      title={customer.name}
      labels={['قديش دفع بالدولار؟', 'قديش دفع بالليرة؟']}
      rate={rate}
      action="سجّل الدفعة"
      renderOutcome={(given) => <After owed={customer.balance} given={given} rate={rate} />}
      onDone={onPay}
      onClose={onClose}
    />
  );
}

/** «تسجّلت الدفعة: $12.30. رجّعلو $7 و63,000 ل.ل» */
export function paidText({ amount, notes }: ReturnType<typeof pay>): string {
  const back = cash({ u: notes.backU, l: notes.backL }, '');
  const paid = notes.paidL ? `${cash({ u: notes.paidU, l: notes.paidL })} (${usd(amount)})` : usd(amount);
  return `تسجّلت الدفعة: ${paid}${back && `. رجّعلو ${back}`}`;
}
