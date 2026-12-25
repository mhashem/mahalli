import { useEffect, useMemo, useRef, useState } from 'react';
import { useToast } from '../../app/ToastHost.tsx';
import { useTill } from '../../app/useTill.ts';
import { useWide } from '../../app/useWide.ts';
import { cartLines, saleLira } from '../../domain/sale.ts';
import type { State } from '../../domain/state.ts';
import { talkToCustomer, type ForCustomer } from '../customer/channel.ts';
import { CameraDialog } from '../scan/CameraDialog.tsx';
import { canScan, GOODS } from '../scan/camera.ts';
import { sameCode, useScanner } from '../scan/useScanner.ts';
import { useBack } from '../../ui/useBack.ts';
import { Done } from './Done.tsx';
import { due, type Flow } from './flow.ts';
import { Invoice } from './Invoice.tsx';
import { NewItem } from './NewItem.tsx';
import { Pay } from './Pay.tsx';
import { PickCustomer } from './PickCustomer.tsx';
import { ScanSheet } from './ScanSheet.tsx';
import { Shelf } from './Shelf.tsx';
import { useSale, type Sale } from './useSale.ts';
import './sell.css';

/** What lies over the screen. One at a time. */
type Over =
  | { what: 'scan' }
  | { what: 'item'; name: string; barcode: string }
  | { what: 'customer' }
  | { what: 'debtor' };

function forCustomer(state: State, flow: Flow): ForCustomer {
  const sold = flow.done;
  const lines = sold?.lines ?? cartLines(state, flow.cart);
  const { total, lira } = due(state, flow);
  return {
    lines: lines.map((l) => ({ id: l.itemId, name: l.name, qty: l.qty, sum: l.qty * l.price })),
    total: sold?.total ?? total,
    lira: sold ? saleLira(sold) : lira,
    back: sold ? { u: sold.backU, l: sold.backL } : null,
    finished: sold !== null,
  };
}
/** Keeps the screen that faces the customer up to date. */
function useCustomerDisplay(shown: ForCustomer): void {
  const latest = useRef(shown);
  const channel = useRef<ReturnType<typeof talkToCustomer>>(null);
  useEffect(() => {
    const till = talkToCustomer(() => latest.current);
    channel.current = till;
    return till.stop;
  }, []);
  useEffect(() => {
    latest.current = shown;
    channel.current?.show(shown);
  }, [shown]);
}

/** Back goes from the money to the invoice, and on a phone from the invoice to the shelf. A finished sale is left. */
function useWayBack({ flow, close, backToCart, next }: Sale): void {
  const wide = useWide();
  useBack(flow.open && !wide, close);
  useBack(flow.step !== 'cart', flow.step === 'pay' ? backToCart : next);
}

function Overlay({
  over,
  sale,
  onCode,
  onClose,
}: {
  over: Over;
  sale: Sale;
  onCode: (code: string) => void;
  onClose: () => void;
}) {
  if (over.what === 'scan')
    return canScan() ? (
      <CameraDialog title="barcode" formats={GOODS} onCode={onCode} onClose={onClose} />
    ) : (
      <ScanSheet onCode={onCode} onClose={onClose} />
    );
  if (over.what === 'item')
    return (
      <NewItem
        name={over.name}
        barcode={over.barcode}
        onSaved={(id) => {
          onClose();
          sale.add(id);
        }}
        onClose={onClose}
      />
    );
  const debtor = over.what === 'debtor';
  return (
    <PickCustomer
      title={debtor ? 'عدفتر مين؟' : 'مين الزبون؟'}
      chosen={sale.flow.cart.customerId}
      orNobody={!debtor}
      onPick={(id) => {
        onClose();
        if (debtor && id) void sale.finish({ customerId: id });
        else sale.forCustomer(id);
      }}
      onClose={onClose}
    />
  );
}

const stepName: Record<Flow['step'], string> = { cart: 'الفاتورة', pay: 'قبض', done: 'خلصت البيعة' };

/** The invoice, the money or the goodbye: what stands next to the shelf. */
function Side({ sale, onOver }: { sale: Sale; onOver: (over: Over) => void }) {
  const { state, branch, user } = useTill();
  const { step, done } = sale.flow;
  if (step === 'done' && done)
    return <Done sold={done} state={state} shop={branch?.name ?? state.shop ?? ''} sale={sale} />;
  if (step === 'pay') return <Pay state={state} sale={sale} onDebtor={() => onOver({ what: 'debtor' })} />;
  const mayDiscount = user?.role !== 'cashier' || state.options.cashierDiscount;
  return (
    <Invoice
      state={state}
      sale={sale}
      mayDiscount={mayDiscount}
      onCustomer={() => onOver({ what: 'customer' })}
    />
  );
}

export function Sell() {
  const { state } = useTill();
  const sale = useSale();
  useWayBack(sale);
  const say = useToast();
  const [query, setQuery] = useState('');
  const [over, setOver] = useState<Over | null>(null);
  const { flow } = sale;

  const scanned = (code: string) => {
    setQuery(''); // a scanner types into the search box when the focus is there
    const item = state.items.find((i) => sameCode(i.barcode, code));
    if (!item) return setOver({ what: 'item', name: '', barcode: code });
    setOver(null);
    if (sale.add(item.id)) say(`انزاد: ${item.name}`, () => sale.add(item.id, -1));
  };
  useScanner(scanned);
  const shown = useMemo(() => forCustomer(state, flow), [state, flow]);
  useCustomerDisplay(shown);

  return (
    <div className="sell" data-open={flow.open}>
      <Shelf
        items={state.items}
        sale={sale}
        query={query}
        onQuery={setQuery}
        onScan={() => setOver({ what: 'scan' })}
        onNew={(name) => setOver({ what: 'item', name, barcode: '' })}
      />
      <section className="sell__side" aria-label={stepName[flow.step]}>
        <Side sale={sale} onOver={setOver} />
      </section>
      {over && <Overlay over={over} sale={sale} onCode={scanned} onClose={() => setOver(null)} />}
    </div>
  );
}
