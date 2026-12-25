import { useState } from 'react';
import { cash, lbp, usd } from '../../domain/money.ts';
import type { State } from '../../domain/state.ts';
import { Button, Money, MoneyKeys } from '../../ui/index.ts';
import { Given } from './Given.tsx';
import type { Sale } from './useSale.ts';

function Change({ due }: Pick<Sale, 'due'>) {
  const { given, typed, enough, back, missing } = due;
  const paid = [given.u ? usd(given.u) : '', given.l ? lbp(given.l) : ''].filter(Boolean).join(' و');
  return (
    <div className="pay__change" aria-live="polite">
      <p>
        <span>وصلك</span>
        <span>{typed ? <Money>{paid}</Money> : 'مزبوط'}</span>
      </p>
      <p>
        <span>{enough ? 'رجّعلو' : 'بعد ناقص'}</span>
        <b>
          <Money>{enough ? cash(back) : usd(missing)}</Money>
        </b>
      </p>
    </div>
  );
}

export interface PayProps {
  state: State;
  sale: Sale;
  /** Whose debt it will be, when the invoice has no customer yet */
  onDebtor: () => void;
}
export function Pay({ state, sale, onDebtor }: PayProps) {
  const [typing, setTyping] = useState(false);
  const { due } = sale;
  const customer = state.customers.find((c) => c.id === sale.flow.cart.customerId);
  const debt = () => (customer ? void sale.finish({ customerId: customer.id }) : onDebtor());
  return (
    <>
      <div className="pay__head">
        <div>
          <p className="pay__total">
            <Money>{usd(due.total)}</Money>
          </p>
          <p>
            <Money>{lbp(due.lira)}</Money>
          </p>
        </div>
        <Button small onClick={sale.backToCart}>
          رجوع
        </Button>
      </div>
      <MoneyKeys
        onUsd={(u) => sale.giveMore({ u })}
        onLbp={(l) => sale.giveMore({ l })}
        onExact={sale.giveExact}
      />
      <Change due={due} />
      <Button kind="done" wide disabled={!due.enough} onClick={() => void sale.finish('cash')}>
        تمّت البيعة
      </Button>
      <div className="sell__pair">
        <Button onClick={() => void sale.finish('card')}>بطاقة</Button>
        <Button kind="debt" onClick={debt}>
          <span className="sell__name">{customer ? `عدفتر ${customer.name}` : 'عالدفتر'}</span>
        </Button>
      </div>
      <Button kind="link" small onClick={() => setTyping(true)}>
        اكتب المبلغ أو صحّحه
      </Button>
      {typing && <Given sale={sale} onClose={() => setTyping(false)} />}
    </>
  );
}
