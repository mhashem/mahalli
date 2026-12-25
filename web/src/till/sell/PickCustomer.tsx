import { useState } from 'react';
import { useToast } from '../../app/ToastHost.tsx';
import { useTill } from '../../app/useTill.ts';
import { MAX_NAME } from '../../domain/limits.ts';
import { usd } from '../../domain/money.ts';
import { Button, Card, ListRow, Money, SearchField, Sheet } from '../../ui/index.ts';
import { SCANNED, useNoScan } from '../scan/useScanner.ts';
import { plain } from './find.ts';

export interface PickCustomerProps {
  title: string;
  chosen: string | null;
  /** Lets one go back to «زبون عادي» */
  orNobody?: boolean;
  onPick: (id: string | null) => void;
  onClose: () => void;
}
/** One box to find a customer or to write a new one. */
export function PickCustomer({ title, chosen, orNobody, onPick, onClose }: PickCustomerProps) {
  const { state, record } = useTill();
  const say = useToast();
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string>();
  useNoScan(() => () => {
    setText(text);
    setProblem(SCANNED);
  });
  const name = text.trim();
  const found = state.customers.filter((c) => plain(c.name).includes(plain(name)));
  const isNew = name !== '' && !found.some((c) => plain(c.name) === plain(name));
  const create = async () => {
    const customerId = crypto.randomUUID();
    try {
      await record({ type: 'customerSaved', customerId, name });
      onPick(customerId);
    } catch (e) {
      say(e instanceof Error ? e.message : String(e));
      onClose();
    }
  };
  return (
    <Sheet title={title} onClose={onClose}>
      <SearchField label="اسم الزبون" value={text} onChange={setText} maxLength={MAX_NAME} />
      {problem && (
        <p role="alert" className="given__problem">
          {problem}
        </p>
      )}
      {isNew && (
        <Button kind="action" wide onClick={() => void create()}>
          {`زيد «${name}»`}
        </Button>
      )}
      {state.customers.length === 0 && !name && <p>اكتب اسم أول زبون عالدفتر.</p>}
      <Card flush>
        {orNobody && !name && (
          <ListRow title="زبون عادي" selected={chosen === null} onPick={() => onPick(null)} />
        )}
        {found.map((c) => (
          <ListRow
            key={c.id}
            title={c.name}
            value={<Money>{usd(c.balance)}</Money>}
            selected={c.id === chosen}
            onPick={() => onPick(c.id)}
          />
        ))}
      </Card>
    </Sheet>
  );
}
