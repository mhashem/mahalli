import { invoiceLabel } from '../domain/invoice.ts';
import { Loaded, More } from '../app/Loaded.tsx';
import { usePages } from '../app/useFetch.ts';
import { useWide } from '../app/useWide.ts';
import { momentIn } from '../domain/days.ts';
import { lbp, usd } from '../domain/money.ts';
import { saleLira } from '../domain/sale.ts';
import { PAY_NAMES } from '../domain/report.ts';
import { Card, Icon, ListRow, Table, TwoPrices, type Column } from '../ui/index.ts';
import type { Invoice } from './types.ts';

interface InvoicesProps {
  /** The days and the branch, as a query */
  asked: string;
  /** More than one branch is in the list: say which */
  named: boolean;
  /** The clock of the shop */
  zone: string;
}
export function Invoices({ asked, named, zone }: InvoicesProps) {
  const list = usePages<Invoice>(`/reports/invoices?${asked}`);
  return (
    <div className="own-stack">
      <div className="own-head">
        <h2 className="mh-section">الفواتير</h2>
        <a className="mh-btn" href={`/api/v1/reports/invoices.csv?${asked}`} download>
          <Icon name="file" size={22} />
          نزّلهن ملف Excel
        </a>
      </div>
      <Loaded from={list}>{(all) => <List invoices={all} named={named} zone={zone} />}</Loaded>
      <More of={list} />
    </div>
  );
}

const key = (i: Invoice) => `${i.branch.id} ${i.saleId}`;
const paid = (i: Invoice) => [PAY_NAMES[i.pay], i.customer].filter(Boolean).join('، ');
const sum = (i: Invoice) => (
  <span className={i.refunded ? 'own-refunded' : undefined}>
    <TwoPrices other={lbp(saleLira(i))}>{usd(i.total)}</TwoPrices>
  </span>
);
const columns = (zone: string): Column<Invoice>[] => [
  { id: 'no', label: 'رقم', cell: (i) => (i.refunded ? `${invoiceLabel(i.no)}، رجعت` : invoiceLabel(i.no)) },
  { id: 'when', label: 'أيمتى', cell: (i) => momentIn(zone, i.at) },
  { id: 'branch', label: 'الفرع', cell: (i) => i.branch.name },
  { id: 'by', label: 'مين باع', cell: (i) => i.by.name ?? 'حدا مش معروف' },
  { id: 'pay', label: 'كيف دفعوا', cell: paid },
  { id: 'total', label: 'المجموع', cell: sum },
];

function List({ invoices, named, zone }: Omit<InvoicesProps, 'asked'> & { invoices: Invoice[] }) {
  const wide = useWide();
  const none = 'ما في فواتير بهالأيام';
  if (wide || invoices.length === 0)
    return (
      <Table
        caption="الفواتير"
        columns={columns(zone).filter((c) => named || c.id !== 'branch')}
        rows={invoices}
        rowKey={key}
        empty={none}
      />
    );
  return (
    <Card flush>
      {invoices.map((i) => (
        <ListRow
          key={key(i)}
          title={`فاتورة ${invoiceLabel(i.no)}${i.refunded ? '، رجعت' : ''}`}
          meta={
            <>
              {[momentIn(zone, i.at), named && i.branch.name].filter(Boolean).join('، ')}
              <span className="own-line">
                {i.by.name ?? 'حدا مش معروف'}، {paid(i)}
              </span>
            </>
          }
          value={sum(i)}
        />
      ))}
    </Card>
  );
}
