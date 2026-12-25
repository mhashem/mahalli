import { useState } from 'react';
import { useTill } from '../../app/useTill.ts';
import { lbp, toLira, type Cash } from '../../domain/money.ts';
import { inDollars, pay as payWith } from '../../domain/payment.ts';
import type { Customer } from '../../domain/state.ts';
import { Button, Facts, Key } from '../../ui/index.ts';
import { Balance } from '../kit/Balance.tsx';
import { Both } from '../kit/Both.tsx';
import { MoneySheet } from '../kit/MoneySheet.tsx';
import { useMore } from '../kit/More.tsx';
import { useWrite } from '../kit/useWrite.ts';
import { day } from '../receipt/text.ts';
import { debtBefore, KEYS } from './debts.ts';
import { NameSheet } from './NameSheet.tsx';
import { paidText, PaySheet } from './PaySheet.tsx';

/** How much they paid: a key, all of it in either currency, or notes that are typed. */
function Paying({ customer }: { customer: Customer }) {
  const { newest, state } = useTill();
  const { write } = useWrite();
  const [typing, setTyping] = useState(false);
  const pay = (paid: (left: number, rate: number) => Cash) => {
    // two quick taps on «كلّن» come before the screen shows that nothing is left
    const { customers, rate } = newest();
    const left = customers.find((c) => c.id === customer.id)?.balance ?? 0;
    if (left <= 0) return;
    const payment = payWith(left, paid(left, rate), rate);
    void write({ type: 'debtPaid', customerId: customer.id, ...payment }, paidText(payment));
  };
  const nothing = customer.balance <= 0;
  const allInLira = toLira(Math.max(0, customer.balance), state.rate);
  return (
    <>
      <h3 className="side__ask">قديش دفع؟</h3>
      <div className="side__keys">
        {KEYS.map((u) => (
          <Key key={u} kind="usd" disabled={nothing} onClick={() => pay(() => inDollars(u))}>
            {`$${u / 100}`}
          </Key>
        ))}
        <Key kind="usd" disabled={nothing} onClick={() => pay(inDollars)}>
          كلّن
        </Key>
      </div>
      <Key
        kind="lira"
        disabled={nothing}
        onClick={() => pay((left, rate) => ({ u: 0, l: toLira(left, rate) }))}
      >
        {nothing ? 'كلّن بالليرة' : `كلّن بالليرة: ${lbp(allInLira)}`}
      </Key>
      <Button small disabled={nothing} onClick={() => setTyping(true)}>
        مبلغ تاني
      </Button>
      {typing && (
        <PaySheet
          customer={customer}
          rate={state.rate}
          onPay={(paid) => {
            setTyping(false);
            pay(() => paid);
          }}
          onClose={() => setTyping(false)}
        />
      )}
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
              <Both cents={m.amount} rate={m.rate} />
            </span>
          ),
        }))}
      />
      {more}
    </>
  );
}

/** What they owed on paper before, or for something that was not sold here. */
function Before({ customer, onClose }: { customer: Customer; onClose: () => void }) {
  const { rate } = useTill().state;
  const { write } = useWrite();
  return (
    <MoneySheet
      title="عليه من قبل"
      labels={['المبلغ بالدولار', 'المبلغ بالليرة']}
      rate={rate}
      action="زيدو عالدفتر"
      onDone={(owed) => {
        onClose();
        void write(...debtBefore(customer.id, owed, rate));
      }}
      onClose={onClose}
    >
      <p className="mh-meta">دين من الدفتر القديم. ما بينحسب بيعة، وما بيغيّر الصندوق.</p>
    </MoneySheet>
  );
}

export function CustomerDetail({ customer }: { customer: Customer }) {
  const [open, setOpen] = useState<'before' | 'name' | null>(null);
  const close = () => setOpen(null);
  return (
    <>
      <h2 className="side__title">{customer.name}</h2>
      <p className="debts__balance">
        <Balance of={customer.balance} />
      </p>
      {customer.balance < 0 ? <p>منحسمها لما يشتري عالدفتر المرة الجاي.</p> : <Paying customer={customer} />}
      <h3 className="side__ask">الحركة</h3>
      <Moves customer={customer} />
      <div className="debts__more">
        <Button small onClick={() => setOpen('before')}>
          عليه من قبل
        </Button>
        <Button kind="link" small onClick={() => setOpen('name')}>
          غيّر الاسم
        </Button>
      </div>
      {open === 'name' && <NameSheet customer={customer} onClose={close} />}
      {open === 'before' && <Before customer={customer} onClose={close} />}
    </>
  );
}
