import { useState, type FormEvent } from 'react';
import { useTill } from '../../app/useTill.ts';
import { MAX_NAME } from '../../domain/limits.ts';
import { usd } from '../../domain/money.ts';
import { Button, Field, Money, Sheet } from '../../ui/index.ts';
import { typedCents } from '../kit/typed.ts';
import { useWrite } from '../kit/useWrite.ts';
import { SCANNED, useNoScan } from '../scan/useScanner.ts';
import { plain } from '../sell/find.ts';

type What = 'supplierBilled' | 'supplierPaid';
interface Problems {
  name?: string;
  amount?: string;
}

/** What the boxes hold, checked and written for one of the two buttons. */
function useSupplier(known: string | undefined, onClose: () => void) {
  const { suppliers } = useTill().state;
  const { write } = useWrite();
  const [name, setName] = useState(known ?? '');
  const [amount, setAmount] = useState('');
  const [problems, setProblems] = useState<Problems>({});
  useNoScan(() => () => {
    setName(name);
    setAmount(amount);
    setProblems({ amount: SCANNED });
  });
  const typed = typedCents(amount);
  // the same supplier written a bit differently is not another one
  const old = suppliers.find((s) => plain(s.name) === plain(name));
  const check = (what: What): Problems => ({
    ...(name.trim() ? {} : { name: 'اكتب اسم المورّد' }),
    ...(typed.value ? {} : { amount: typed.problem ?? 'اكتب المبلغ' }),
    ...(what === 'supplierPaid' && (typed.value ?? 0) > (old?.owed ?? 0)
      ? { amount: 'أكتر من اللي إلو' }
      : {}),
  });
  const type = (put: (text: string) => void) => (text: string) => {
    setProblems({});
    put(text);
  };
  const save = (what: What) => {
    const found = check(what);
    setProblems(found);
    if (found.name || found.amount || !typed.value) return;
    onClose();
    const said = what === 'supplierBilled' ? 'تسجّلت الفاتورة' : 'تسجّلت الدفعة';
    void write({ type: what, name: old?.name ?? name.trim(), amount: typed.value }, said);
  };
  return {
    name: { value: name, onChange: type(setName), error: problems.name },
    amount: { value: amount, onChange: type(setAmount), error: problems.amount ?? typed.problem },
    owed: old?.owed ?? 0,
    save,
  };
}

export interface SupplierSheetProps {
  /** None: a new one */
  name?: string;
  onClose: () => void;
}
/** A bill that came, or a part of what is owed. The whole of it is one tap in the list. */
export function SupplierSheet({ name, onClose }: SupplierSheetProps) {
  const supplier = useSupplier(name, onClose);
  const submit = (e: FormEvent) => {
    e.preventDefault();
    supplier.save('supplierBilled');
  };
  return (
    <Sheet title={name ?? 'فاتورة مورّد'} onClose={onClose}>
      <form className="typed-form" onSubmit={submit}>
        {name === undefined && <Field label="المورّد" maxLength={MAX_NAME} focusHere {...supplier.name} />}
        {supplier.owed > 0 && (
          <p>
            إلو <Money>{usd(supplier.owed)}</Money>
          </p>
        )}
        <Field
          label="المبلغ بالدولار"
          big
          inputMode="decimal"
          focusHere={name !== undefined}
          {...supplier.amount}
        />
        <Button kind="action" type="submit" className="save" wide>
          وصلت فاتورة
        </Button>
        {supplier.owed > 0 && (
          <Button wide className="save" onClick={() => supplier.save('supplierPaid')}>
            دفعناله
          </Button>
        )}
      </form>
    </Sheet>
  );
}
