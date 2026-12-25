import { useState, type FormEvent } from 'react';
import { useTill } from '../../app/useTill.ts';
import { MAX_NAME } from '../../domain/limits.ts';
import { cash, lbp, toLira, usd, worth, type Cash } from '../../domain/money.ts';
import { inDollars, pay } from '../../domain/payment.ts';
import { Button, Field, Key, Sheet } from '../../ui/index.ts';
import { Shortage } from '../drawer/Shortage.tsx';
import { After } from '../kit/After.tsx';
import { Both } from '../kit/Both.tsx';
import { EMPTY, MoneyBoxes, readBoxes } from '../kit/MoneyBoxes.tsx';
import { Moves } from '../kit/Moves.tsx';
import { useWrite } from '../kit/useWrite.ts';
import { SCANNED, useNoScan } from '../scan/useScanner.ts';
import { plain } from '../sell/find.ts';

interface Problems {
  name?: string;
  amount?: string;
}
const TYPE_IT = 'اكتب المبلغ';

/** What the boxes hold, checked and written as a bill or as a payment. */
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
  const owed = Math.max(0, old?.owed ?? 0);
  const type =
    <T,>(put: (typed: T) => void) =>
    (next: T) => {
      setProblems({});
      put(next);
    };
  const bill = () => {
    const found: Problems = {
      ...(name.trim() ? {} : { name: 'اكتب اسم المورّد' }),
      ...(typed || isWrong ? {} : { amount: TYPE_IT }),
    };
    setProblems(found);
    if (found.name || !typed) return;
    onClose();
    const body = { name: old?.name ?? name.trim(), amount: worth(typed, rate), rate };
    void write({ type: 'supplierBilled', ...body }, 'تسجّلت الفاتورة');
  };
  const payWith = (paid: Cash) => {
    const { amount, notes } = pay(owed, paid, rate);
    const over = cash({ u: notes.backU, l: notes.backL }, '');
    if (over) return setProblems({ amount: `أكتر من اللي إلو. بيرجعلك ${over}` });
    onClose();
    const said = `دفعنا ${cash(paid)} لـ ${old?.name ?? name}`;
    void write({ type: 'supplierPaid', name: old?.name ?? name, amount, notes }, said);
  };
  const payTyped = () => {
    if (typed) payWith(typed);
    else if (!isWrong) setProblems({ amount: TYPE_IT });
  };
  return {
    name: { value: name, onChange: type(setName), error: problems.name },
    boxes: { value: boxes, onChange: type(setBoxes), error: problems.amount, rate },
    typed,
    owed,
    moves: old?.moves ?? [],
    bill,
    payWith,
    payTyped,
  };
}
type SupplierWork = ReturnType<typeof useSupplier>;

/** All that is owed, in one tap, in either currency. */
function PayAll({ supplier: { owed, boxes, payWith } }: { supplier: SupplierWork }) {
  const lira = toLira(owed, boxes.rate);
  const ways = [
    { kind: 'usd', label: `كلّن بالدولار: ${usd(owed)}`, all: inDollars(owed) },
    { kind: 'lira', label: `كلّن بالليرة: ${lbp(lira)}`, all: { u: 0, l: lira } },
  ] as const;
  return ways.map(({ kind, label, all }) => (
    <div key={kind} className="supplier__all">
      <Key kind={kind} onClick={() => payWith(all)}>
        {label}
      </Key>
      <Shortage out={all} />
    </div>
  ));
}

const AMOUNT = ['المبلغ بالدولار', 'المبلغ بالليرة'] as const;

/** Paying what is owed: all of it by a key, or notes that are typed. A bill can come in between. */
function Owed({ supplier }: { supplier: SupplierWork }) {
  const { owed, boxes, typed } = supplier;
  return (
    <>
      <p className="supplier__owed">
        إلو <Both cents={owed} rate={boxes.rate} />
      </p>
      <h3 className="side__ask">قديش دفعنا؟</h3>
      <PayAll supplier={supplier} />
      <h3 className="side__ask">أو مبلغ تاني</h3>
      <MoneyBoxes labels={AMOUNT} {...boxes} />
      {typed && !boxes.error && (
        <>
          <After owed={owed} given={typed} rate={boxes.rate} whose="إلو" over="أكتر من اللي إلو. بيرجعلك" />
          <Shortage out={typed} />
        </>
      )}
      <Button kind="main" type="submit" wide>
        دفعناله
      </Button>
      <Button wide onClick={supplier.bill}>
        وصلت فاتورة جديدة
      </Button>
    </>
  );
}

function Bill({ supplier, isNew }: { supplier: SupplierWork; isNew: boolean }) {
  return (
    <>
      {isNew && <Field label="المورّد" maxLength={MAX_NAME} focusHere {...supplier.name} />}
      <MoneyBoxes labels={AMOUNT} focusHere={!isNew} {...supplier.boxes} />
      <Button kind="main" type="submit" wide>
        وصلت فاتورة
      </Button>
    </>
  );
}

export interface SupplierSheetProps {
  /** None: a bill, perhaps of a new one */
  name?: string;
  onClose: () => void;
}
/** A supplier who waits for money gets paid here; for the others, and for a new one, it is a bill that came. */
export function SupplierSheet({ name, onClose }: SupplierSheetProps) {
  const supplier = useSupplier(name, onClose);
  const isPaying = name !== undefined && supplier.owed > 0;
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (isPaying) supplier.payTyped();
    else supplier.bill();
  };
  return (
    <Sheet title={name ?? 'فاتورة مورّد'} onClose={onClose}>
      <form className="typed-form" onSubmit={submit}>
        {isPaying ? <Owed supplier={supplier} /> : <Bill supplier={supplier} isNew={name === undefined} />}
      </form>
      {name !== undefined && (
        <>
          <h3 className="side__ask">الحركة</h3>
          <Moves of={supplier.moves} paid="دفعنا" />
        </>
      )}
    </Sheet>
  );
}
