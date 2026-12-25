import { useState, type FormEvent } from 'react';
import { useTill } from '../../app/useTill.ts';
import { MAX_CENTS, MAX_NAME } from '../../domain/limits.ts';
import { parseCents } from '../../domain/money.ts';
import { Button, Field, Sheet } from '../../ui/index.ts';
import { SCANNED, useNoScan } from '../scan/useScanner.ts';

/** What is wrong with an amount, said while it is typed. */
function amountProblem(text: string): string | undefined {
  if (!text.trim()) return undefined;
  const cents = parseCents(text);
  if (cents === null) return 'اكتب رقم، متل 1.50';
  return cents > MAX_CENTS ? 'المبلغ أكبر من اللازم' : undefined;
}

/** What was typed, and the way to write it. */
function useNewItem(found: string, barcode: string, onSaved: (itemId: string) => void) {
  const { record } = useTill();
  const [typed, setTyped] = useState({ name: found, price: '', cost: '' });
  const [problem, setProblem] = useState<string>();
  const wrong = { price: amountProblem(typed.price), cost: amountProblem(typed.cost) };
  const type = (field: keyof typeof typed) => (text: string) => setTyped((t) => ({ ...t, [field]: text }));
  useNoScan(() => () => {
    setTyped(typed);
    setProblem(SCANNED);
  });
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (wrong.price || wrong.cost) return;
    const name = typed.name.trim();
    const price = parseCents(typed.price);
    if (!name || !price) return setProblem('اكتب الاسم والسعر');
    const cost = parseCents(typed.cost) ?? 0;
    const item = { id: crypto.randomUUID(), name, cat: 'other', price, cost, min: 0, barcode } as const;
    try {
      await record({ type: 'itemSaved', item });
      onSaved(item.id);
    } catch (fault) {
      setProblem(fault instanceof Error ? fault.message : String(fault));
    }
  };
  return { typed, type, wrong, problem, save };
}

export interface NewItemProps {
  name: string;
  barcode: string;
  onSaved: (itemId: string) => void;
  onClose: () => void;
}
/** An item nobody knew, added in the middle of a sale: the name and the price are enough. */
export function NewItem({ name, barcode, onSaved, onClose }: NewItemProps) {
  const { user } = useTill();
  const { typed, type, wrong, problem, save } = useNewItem(name, barcode, onSaved);
  return (
    <Sheet title="غرض جديد" onClose={onClose}>
      <form className="new-item" onSubmit={save}>
        {barcode && (
          <p>
            أول مرة منشوف هالـ barcode: <bdi>{barcode}</bdi>
          </p>
        )}
        <Field
          label="الاسم"
          value={typed.name}
          onChange={type('name')}
          maxLength={MAX_NAME}
          focusHere={!name}
        />
        <Field
          label="سعر البيع بالدولار"
          inputMode="decimal"
          value={typed.price}
          onChange={type('price')}
          error={wrong.price}
          focusHere={name !== ''}
        />
        {/* what goods cost is not for a cashier; the owner fills it in later */}
        {user?.role !== 'cashier' && (
          <Field
            label="الكلفة بالدولار"
            hint="إذا بتعرفها، ليطلع الربح مزبوط"
            inputMode="decimal"
            value={typed.cost}
            onChange={type('cost')}
            error={wrong.cost}
          />
        )}
        <p role="alert" className="given__problem">
          {problem}
        </p>
        <Button kind="main" type="submit" wide>
          احفظ وزيده عالفاتورة
        </Button>
      </form>
    </Sheet>
  );
}
