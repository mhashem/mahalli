import { cash, usd, type Cash } from '../../domain/money.ts';
import { pay } from '../../domain/payment.ts';
import type { Customer } from '../../domain/state.ts';
import { Shortage } from '../drawer/Shortage.tsx';
import { After } from '../kit/After.tsx';
import { MoneySheet } from '../kit/MoneySheet.tsx';

export interface PaySheetProps {
  customer: Customer;
  rate: number;
  onPay: (paid: Cash) => void;
  onClose: () => void;
}
/** What leaves the drawer for these notes. Below zero they bring in. */
const change = (owed: number, given: Cash, rate: number): Cash => {
  const { notes } = pay(owed, given, rate);
  return { u: notes.backU - notes.paidU, l: notes.backL - notes.paidL };
};
/** Notes that no key has: another amount, lira, or some of each. */
export function PaySheet({ customer, rate, onPay, onClose }: PaySheetProps) {
  return (
    <MoneySheet
      title={customer.name}
      labels={['قديش دفع بالدولار؟', 'قديش دفع بالليرة؟']}
      rate={rate}
      action="سجّل الدفعة"
      renderOutcome={(given) => (
        <>
          <After
            owed={customer.balance}
            given={given}
            rate={rate}
            whose="عليه"
            over="أكتر من اللي عليه. رجّعلو"
          />
          {given && <Shortage out={change(customer.balance, given, rate)} />}
        </>
      )}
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
