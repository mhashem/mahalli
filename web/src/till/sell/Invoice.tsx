import { useMemo } from 'react';
import { useToast } from '../../app/ToastHost.tsx';
import { lbp, usd } from '../../domain/money.ts';
import { cartLines } from '../../domain/sale.ts';
import type { State } from '../../domain/state.ts';
import { Button, CartLine, Chips, Money } from '../../ui/index.ts';
import type { Sale } from './useSale.ts';

const DISCOUNTS = [
  { id: 0, label: 'بلا' },
  { id: 5, label: '5%' },
  { id: 10, label: '10%' },
];

export interface InvoiceProps {
  state: State;
  sale: Sale;
  mayDiscount: boolean;
  onCustomer: () => void;
}
/** The invoice before «قبض». */
export function Invoice({ state, sale, mayDiscount, onCustomer }: InvoiceProps) {
  const say = useToast();
  const { cart, held } = sale.flow;
  const lines = useMemo(() => cartLines(state, cart), [state, cart]);
  const empty = lines.length === 0;
  const customer = state.customers.find((c) => c.id === cart.customerId);
  const discount = (percent: number) =>
    percent > 0 && !mayDiscount ? say('الحسم بدو صاحب المحل') : sale.discount(percent);
  return (
    <>
      <div className="invoice__head">
        <Button small className="sell__narrow" onClick={sale.close}>
          رجوع
        </Button>
        <Button small className="invoice__customer" onClick={onCustomer}>
          {customer?.name ?? 'زبون عادي'}
        </Button>
        <Button small kind="debt" onClick={sale.hold}>
          {held && empty ? 'رجّع المعلّقة' : 'علّقها'}
        </Button>
      </div>
      <div className="invoice__lines">
        {empty && <p className="invoice__empty">بلّش بأول غرض</p>}
        {lines.map((l) => (
          <CartLine
            key={l.itemId}
            name={l.name}
            sum={usd(l.price * l.qty)}
            qty={l.qty}
            onMore={() => sale.add(l.itemId)}
            onLess={() => sale.add(l.itemId, -1)}
          />
        ))}
      </div>
      <div className="invoice__discount">
        <span aria-hidden="true">حسم</span>
        <Chips label="حسم" look="equal" options={DISCOUNTS} value={cart.discount} onChange={discount} />
      </div>
      <p className="invoice__total">
        <span className="mh-amount">
          <Money>{usd(sale.due.total)}</Money>
        </span>
        <Money>{lbp(sale.due.lira)}</Money>
      </p>
      <Button kind="main" wide disabled={empty} onClick={sale.toPay}>
        قبض
      </Button>
    </>
  );
}
