import { useState } from 'react';
import { useTill } from '../../app/useTill.ts';
import { usd } from '../../domain/money.ts';
import { Button, Card, Money } from '../../ui/index.ts';
import { useWrite } from '../kit/useWrite.ts';
import { suppliersFirst, type Supplier } from './expenses.ts';
import { SupplierSheet } from './SupplierSheet.tsx';

function Row({ supplier, onOpen }: { supplier: Supplier; onOpen: () => void }) {
  const { newest } = useTill();
  const { write } = useWrite();
  const { name, owed } = supplier;
  const payAll = () => {
    const amount = newest().suppliers.find((s) => s.name === name)?.owed ?? 0; // a second tap finds nothing to pay
    if (amount > 0) void write({ type: 'supplierPaid', name, amount }, `دفعنا ${usd(amount)} لـ ${name}`);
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
              إلو <Money>{usd(owed)}</Money>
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
