import { useState } from 'react';
import { useTill } from '../../app/useTill.ts';
import { usd } from '../../domain/money.ts';
import { inDollars, pay } from '../../domain/payment.ts';
import { Button, Card } from '../../ui/index.ts';
import { Both } from '../kit/Both.tsx';
import { useWrite } from '../kit/useWrite.ts';
import { suppliersFirst, type Supplier } from './expenses.ts';
import { SupplierSheet } from './SupplierSheet.tsx';

function Row({ supplier, onOpen }: { supplier: Supplier; onOpen: () => void }) {
  const { newest, state } = useTill();
  const { write } = useWrite();
  const { name, owed } = supplier;
  const payAll = () => {
    const { suppliers, rate } = newest();
    const due = suppliers.find((s) => s.name === name)?.owed ?? 0; // a second tap finds nothing to pay
    if (due <= 0) return;
    void write(
      { type: 'supplierPaid', name, ...pay(due, inDollars(due), rate) },
      `دفعنا ${usd(due)} لـ ${name}`,
    );
  };
  return (
    <li className="supplier">
      <span>
        <Button kind="link" onClick={onOpen}>
          {name}
        </Button>
        <span className="mh-meta">
          {owed > 0 ? (
            <>
              إلو <Both cents={owed} rate={state.rate} />
            </>
          ) : (
            'ما إلو شي'
          )}
        </span>
      </span>
      <Button small disabled={owed <= 0} onClick={payAll}>
        {owed > 0 ? 'دفعناله' : 'خالص'}
      </Button>
    </li>
  );
}

export function Suppliers() {
  const { suppliers } = useTill().state;
  const [open, setOpen] = useState<{ name?: string } | null>(null);
  return (
    <Card
      title="الموردين: شو عليك"
      side={
        <Button small onClick={() => setOpen({})}>
          فاتورة مورّد
        </Button>
      }
    >
      {suppliers.length > 0 ? (
        <ul className="suppliers">
          {suppliersFirst(suppliers).map((s) => (
            <Row key={s.name} supplier={s} onOpen={() => setOpen({ name: s.name })} />
          ))}
        </ul>
      ) : (
        <p className="mh-meta">ما في موردين بعد. سجّل أول فاتورة وبيصيروا هون.</p>
      )}
      {open && <SupplierSheet name={open.name} onClose={() => setOpen(null)} />}
    </Card>
  );
}
