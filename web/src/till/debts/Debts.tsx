import { useMemo, useState } from 'react';
import { useTill } from '../../app/useTill.ts';
import type { Customer } from '../../domain/state.ts';
import { Button, Empty, ListRow, SearchField } from '../../ui/index.ts';
import { Balance } from '../kit/Balance.tsx';
import { Both } from '../kit/Both.tsx';
import { useMore } from '../kit/More.tsx';
import { Panes } from '../kit/Panes.tsx';
import { CustomerDetail } from './CustomerDetail.tsx';
import { debtors, lastMove, outside } from './debts.ts';
import { NameSheet } from './NameSheet.tsx';
import './debts.css';

function Rows({
  rows,
  chosen,
  onPick,
}: {
  rows: Customer[];
  chosen?: Customer;
  onPick: (id: string) => void;
}) {
  const { shown, more } = useMore(rows);
  return (
    <>
      {shown.map((c) => (
        <ListRow
          key={c.id}
          title={c.name}
          meta={lastMove(c)}
          value={<Balance of={c.balance} />}
          selected={c.id === chosen?.id}
          onPick={() => onPick(c.id)}
        />
      ))}
      {more}
    </>
  );
}

function Top({ query, onQuery, onNew }: { query: string; onQuery: (q: string) => void; onNew: () => void }) {
  const { state } = useTill();
  return (
    <>
      <div className="debts__sum">
        <span>إلك برّا</span>
        <b>
          <Both cents={outside(state.customers)} rate={state.rate} />
        </b>
      </div>
      <div className="debts__tools">
        <SearchField label="فتّش عن زبون" value={query} onChange={onQuery} />
        <Button kind="action" onClick={onNew}>
          زبون جديد
        </Button>
      </div>
    </>
  );
}

export default function Debts() {
  const { customers } = useTill().state;
  const [query, setQuery] = useState('');
  const [picked, setPicked] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const rows = useMemo(() => debtors(customers, query), [customers, query]);
  const chosen = customers.find((c) => c.id === picked) ?? rows[0];
  const nobody = customers.length === 0 ? 'الدفتر فاضي بعد' : 'ما في زبون بهالاسم';
  return (
    <>
      <Panes
        top={<Top query={query} onQuery={setQuery} onNew={() => setAdding(true)} />}
        list={
          rows.length > 0 ? (
            <Rows rows={rows} chosen={chosen} onPick={setPicked} />
          ) : (
            <Empty title={nobody} hint="زيد زبون من فوق، أو وقت ما تبيع عالدفتر." />
          )
        }
        sideName="الزبون"
        onUse={() => chosen && setPicked(chosen.id)}
        side={chosen && <CustomerDetail key={chosen.id} customer={chosen} />}
        open={picked !== null}
        onBack={() => setPicked(null)}
      />
      {adding && <NameSheet onSaved={setPicked} onClose={() => setAdding(false)} />}
    </>
  );
}
