import { invoiceLabel } from '../../domain/invoice.ts';
import { createPortal } from 'react-dom';
import { lbp, usd } from '../../domain/money.ts';
import { saleLira } from '../../domain/sale.ts';
import { Money } from '../../ui/index.ts';
import { barsPath, ean13, invoiceCode } from './barcode.ts';
import { clock, day, payment, type ReceiptOf } from './text.ts';
import './receipt.css';

function Bars({ no }: { no: number }) {
  const bits = ean13(invoiceCode(no));
  return (
    <svg
      className="receipt__bars"
      viewBox={`0 0 ${bits.length} 27`}
      shapeRendering="crispEdges"
      role="img"
      aria-label="barcode الفاتورة"
    >
      <path d={barsPath(bits, 27)} />
    </svg>
  );
}
const Row = ({ label, value }: { label: string; value: string }) => (
  <p className="receipt__row">
    <span>{label}</span>
    <b>
      <Money>{value}</Money>
    </b>
  </p>
);

/** On paper only: it is on the page next to the app, and shows when `window.print()` is called. 80 mm wide. */
export function Receipt(of: ReceiptOf) {
  const { sale, shop } = of;
  return createPortal(
    <article className="receipt">
      <h1>{shop}</h1>
      <p className="receipt__row receipt__cut">
        <span>{`فاتورة ${invoiceLabel(sale.no)}`}</span>
        <bdi>{`${day(sale.at)} ${clock(sale.at)}`}</bdi>
      </p>
      {sale.lines.map((l) => (
        <Row key={l.itemId} label={`${l.name} × ${l.qty}`} value={usd(l.qty * l.price)} />
      ))}
      <div className="receipt__cut">
        {sale.discount > 0 && <Row label="حسم" value={`${sale.discount}%`} />}
        <p className="receipt__row receipt__total">
          <b>المجموع</b>
          <strong>
            <Money>{usd(sale.total)}</Money>
          </strong>
        </p>
        <p className="receipt__lira">
          <Money>{lbp(saleLira(sale))}</Money>
        </p>
      </div>
      {payment(of).map((p) => (
        <Row key={p.label} {...p} />
      ))}
      <p className="receipt__rate">{`سعر الصرف: ${sale.rate.toLocaleString('en-US')}`}</p>
      <footer className="receipt__cut">
        <Bars no={sale.no} />
        <p>للترجيع، منمرّر هالخط</p>
        <p className="receipt__bye">الله معك، ونطرينك</p>
      </footer>
    </article>,
    document.body,
  );
}
