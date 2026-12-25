import { useState, type FormEvent } from 'react';
import { useTill } from '../../app/useTill.ts';
import { MAX_NAME } from '../../domain/limits.ts';
import { cash, worth } from '../../domain/money.ts';
import { pay } from '../../domain/payment.ts';
import { Button, Field, Sheet } from '../../ui/index.ts';
import { Both } from '../kit/Both.tsx';
import { EMPTY, MoneyBoxes, readBoxes } from '../kit/MoneyBoxes.tsx';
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
  const { suppliers, rate } = useTill().state;
  const { write } = useWrite();
  const [name, setName] = useState(known ?? '');
  const [boxes, setBoxes] = useState(EMPTY);
  const [problems, setProblems] = useState<Problems>({});
  useNoScan(() => () => {
    setName(name);
    setBoxes(boxes);
    setProblems({ amount: SCANNED });
  });
  const { cash: typed, isWrong } = readBoxes(boxes, rate);
  // the same supplier written a bit differently is not another one
  const old = suppliers.find((s) => plain(s.name) === plain(name));
  const owed = old?.owed ?? 0;
  const payment = pay(Math.max(0, owed), typed ?? { u: 0, l: 0 }, rate);
  const over = cash({ u: payment.notes.backU, l: payment.notes.backL }, '');
  const check = (what: What): Problems => ({
    ...(name.trim() ? {} : { name: 'اكتب اسم المورّد' }),
    ...(typed || isWrong ? {} : { amount: 'اكتب المبلغ' }),
    ...(what === 'supplierPaid' && over ? { amount: `أكتر من اللي إلو. بيرجعلك ${over}` } : {}),
  });
  const type =
    <T,>(put: (typed: T) => void) =>
    (next: T) => {
      setProblems({});
      put(next);
    };
  const save = (what: What) => {
    const found = check(what);
    setProblems(found);
    if (found.name || found.amount || !typed) return;
    onClose();
    const who = old?.name ?? name.trim();
    if (what === 'supplierPaid') void write({ type: what, name: who, ...payment }, 'تسجّلت الدفعة');
    else void write({ type: what, name: who, amount: worth(typed, rate), rate }, 'تسجّلت الفاتورة');
  };
  return {
    name: { value: name, onChange: type(setName), error: problems.name },
    boxes: { value: boxes, onChange: type(setBoxes), error: problems.amount, rate },
    owed,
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
            إلو <Both cents={supplier.owed} rate={supplier.boxes.rate} />
          </p>
        )}
        <MoneyBoxes
          labels={['المبلغ بالدولار', 'المبلغ بالليرة']}
          focusHere={name !== undefined}
          {...supplier.boxes}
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
