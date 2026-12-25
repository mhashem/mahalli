import { useState } from 'react';
import { useTill } from '../../app/useTill.ts';
import { usd } from '../../domain/money.ts';
import type { Customer } from '../../domain/state.ts';
import { Button, Facts, Key, Money } from '../../ui/index.ts';
import { AmountSheet } from '../kit/AmountSheet.tsx';
import { Balance } from '../kit/Balance.tsx';
import { useMore } from '../kit/More.tsx';
import { typedCents } from '../kit/typed.ts';
import { useWrite } from '../kit/useWrite.ts';
import { day } from '../receipt/text.ts';
import { payments, tooMuch } from './debts.ts';
import { NameSheet } from './NameSheet.tsx';

/** How much they paid: a key, all of it, or an amount that is typed. */
function Paying({ customer, onOther }: { customer: Customer; onOther: () => void }) {
  const { newest } = useTill();
  const { write } = useWrite();
  const pay = (wanted: number) => {
    // two quick taps on «كلّن» come before the screen shows that nothing is left
    const left = newest().customers.find((c) => c.id === customer.id)?.balance ?? 0;
    const amount = Math.min(wanted, left);
    if (amount <= 0) return;
    void write({ type: 'debtPaid', customerId: customer.id, amount }, `تسجّلت الدفعة: ${usd(amount)}`);
  };
  const nothing = customer.balance <= 0;
  return (
    <>
      <h3 className="side__ask">قديش دفع؟</h3>
      <div className="side__keys">
        {payments(customer.balance).map(({ label, amount }) => (
          <Key key={label} kind="usd" disabled={nothing} onClick={() => pay(amount)}>
            {label}
          </Key>
        ))}
      </div>
      <Button small disabled={nothing} onClick={onOther}>
        مبلغ تاني
      </Button>
    </>
  );
}

function Moves({ customer }: { customer: Customer }) {
  const { shown, more } = useMore(customer.moves.map((m, i) => ({ ...m, id: i })).toReversed(), 30);
  if (shown.length === 0) return <p className="mh-meta">ما في حركة بعد</p>;
  return (
    <>
      <Facts
        rows={shown.map((m) => ({
          id: m.id,
          label: `${m.text} · \u2066${day(m.at)}\u2069`,
          value: (
            <span className={m.amount < 0 ? 'debts__in' : undefined}>
              <Money>{usd(m.amount)}</Money>
            </span>
          ),
        }))}
      />
      {more}
    </>
  );
}

export function CustomerDetail({ customer }: { customer: Customer }) {
  const { write } = useWrite();
  const [open, setOpen] = useState<'amount' | 'name' | null>(null);
  const close = () => setOpen(null);
  return (
    <>
      <h2 className="side__title">{customer.name}</h2>
      <p className="debts__balance">
        <Balance of={customer.balance} />
      </p>
      {customer.balance < 0 ? (
        <p>منحسمها لما يشتري عالدفتر المرة الجاي.</p>
      ) : (
        <Paying customer={customer} onOther={() => setOpen('amount')} />
      )}
      <h3 className="side__ask">الحركة</h3>
      <Moves customer={customer} />
      <Button kind="link" small onClick={() => setOpen('name')}>
        غيّر الاسم
      </Button>
      {open === 'name' && <NameSheet customer={customer} onClose={close} />}
      {open === 'amount' && (
        <AmountSheet
          title={customer.name}
          label="قديش دفع بالدولار؟"
          action="سجّل الدفعة"
          read={typedCents}
          tooMuch={tooMuch(customer.balance)}
          onDone={(amount) => {
            close();
            void write({ type: 'debtPaid', customerId: customer.id, amount }, `تسجّلت الدفعة: ${usd(amount)}`);
          }}
          onClose={close}
        />
      )}
    </>
  );
}
