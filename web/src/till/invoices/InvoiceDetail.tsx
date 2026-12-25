import { invoiceLabel } from '../../domain/invoice.ts';
import { useNow } from '../../app/useNow.ts';
import { useTill } from '../../app/useTill.ts';
import { lbp, usd } from '../../domain/money.ts';
import { saleLira } from '../../domain/sale.ts';
import type { Customer, Sale } from '../../domain/state.ts';
import { Button, Money } from '../../ui/index.ts';
import { useNames } from '../kit/names.ts';
import { useWrite } from '../kit/useWrite.ts';
import { Receipt } from '../receipt/Receipt.tsx';
import { giveBack, metaOf } from './list.ts';

function Refund({ sale, customer }: { sale: Sale; customer?: Customer }) {
  const { newest } = useTill();
  const { write } = useWrite();
  const refund = () => {
    // another till may have done it since this was drawn
    if (newest().sales.find((s) => s.saleId === sale.saleId)?.refunded) return;
    void write({ type: 'refunded', saleId: sale.saleId }, 'رجعت البيعة، والبضاعة رجعت عالرف');
  };
  return (
    <>
      <Button kind={sale.refunded ? 'plain' : 'danger'} wide disabled={sale.refunded} onClick={refund}>
        {sale.refunded ? 'مرتجعة' : 'رجّع البيعة'}
      </Button>
      {sale.refunded && (
        <p className="invoice-back">
          <Money>{giveBack(sale, customer?.name ?? '', customer?.balance ?? 0)}</Money>
        </p>
      )}
    </>
  );
}

/** One invoice as it was sold: its own prices and its own rate, whatever changed since. */
export function InvoiceDetail({ sale }: { sale: Sale }) {
  const { state, branch } = useTill();
  const nameOf = useNames();
  const now = useNow();
  const customer = state.customers.find((c) => c.id === sale.customerId);
  return (
    <>
      <h2 className="side__title">{`فاتورة ${invoiceLabel(sale.no)}`}</h2>
      <p className="invoice-meta">
        {metaOf(sale, nameOf(sale.by), now)}
        {customer && ` · ${customer.name}`}
      </p>
      <ul className="invoice-lines">
        {sale.lines.map((l) => (
          <li key={l.itemId}>
            <span>{`${l.name} × ${l.qty}`}</span>
            <b>
              <Money>{usd(l.qty * l.price)}</Money>
            </b>
          </li>
        ))}
        {sale.discount > 0 && (
          <li>
            <span>حسم</span>
            <b>
              <bdi>{`${sale.discount}%`}</bdi>
            </b>
          </li>
        )}
      </ul>
      <div className="invoice-total">
        <p>
          <span>المجموع</span>
          <Money>{usd(sale.total)}</Money>
        </p>
        <p className="mh-meta">
          <span>{`سعر الصرف: ${sale.rate.toLocaleString('en-US')}`}</span>
          <span className="invoice-lira">
            <Money>{lbp(saleLira(sale))}</Money>
          </span>
        </p>
      </div>
      <Button wide onClick={() => window.print()}>
        اطبع مرة تانية
      </Button>
      <Refund sale={sale} customer={customer} />
      <Receipt sale={sale} shop={branch?.name ?? state.shop ?? ''} customer={customer?.name ?? null} />
    </>
  );
}
