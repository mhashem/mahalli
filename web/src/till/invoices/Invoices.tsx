import { invoiceLabel } from '../../domain/invoice.ts';
import { useMemo, useState } from 'react';
import { useToast } from '../../app/ToastHost.tsx';
import { useNow } from '../../app/useNow.ts';
import { useTill } from '../../app/useTill.ts';
import { usd } from '../../domain/money.ts';
import type { Sale } from '../../domain/state.ts';
import { Empty, ListRow, Money, SearchField } from '../../ui/index.ts';
import { useMore } from '../kit/More.tsx';
import { useNames } from '../kit/names.ts';
import { Panes } from '../kit/Panes.tsx';
import { invoiceOf } from '../receipt/barcode.ts';
import { useScanner } from '../scan/useScanner.ts';
import { InvoiceDetail } from './InvoiceDetail.tsx';
import { invoices, metaOf } from './list.ts';
import './invoices.css';

function Rows({ rows, chosen, onPick }: { rows: Sale[]; chosen?: Sale; onPick: (id: string) => void }) {
  const nameOf = useNames();
  const now = useNow();
  const { shown, more } = useMore(rows);
  return (
    <>
      {shown.map((s) => (
        <ListRow
          key={s.saleId}
          title={`فاتورة ${invoiceLabel(s.no)}`}
          meta={metaOf(s, nameOf(s.by), now)}
          value={
            <span className={s.refunded ? 'mh-danger' : undefined}>{<Money>{usd(s.total)}</Money>}</span>
          }
          selected={s === chosen}
          onPick={() => onPick(s.saleId)}
        />
      ))}
      {more}
    </>
  );
}

export default function Invoices() {
  const { state } = useTill();
  const say = useToast();
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const rows = useMemo(() => invoices(state.sales, query), [state.sales, query]);
  const chosen = state.sales.find((s) => s.saleId === picked) ?? rows[0];
  useScanner((code) => {
    setQuery(''); // the scanner typed it in the search box when the focus was there
    const no = invoiceOf(code);
    const sale = state.sales.findLast((s) => s.no === no);
    if (sale) setPicked(sale.saleId);
    else say(no === null ? 'هيدا مش وصل من عنّا' : `ما في فاتورة رقمها ${invoiceLabel(no)}`);
  });
  if (state.sales.length === 0)
    return <Empty icon="invoices" title="ما في فواتير بعد" hint="كل بيعة بتخلص بتبيّن هون." />;
  return (
    <Panes
      top={<SearchField label="رقم الفاتورة" inputMode="numeric" value={query} onChange={setQuery} />}
      list={
        rows.length > 0 ? (
          <Rows rows={rows} chosen={chosen} onPick={setPicked} />
        ) : (
          <Empty title="ما في فاتورة بهالرقم" />
        )
      }
      sideName="الفاتورة"
      onUse={() => chosen && setPicked(chosen.saleId)}
      side={chosen && <InvoiceDetail sale={chosen} />}
      open={picked !== null}
      onBack={() => setPicked(null)}
    />
  );
}
