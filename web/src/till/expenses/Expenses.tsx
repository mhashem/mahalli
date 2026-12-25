import { useNow } from '../../app/useNow.ts';
import { useTill } from '../../app/useTill.ts';
import { lbp, usd } from '../../domain/money.ts';
import { Card, Facts, TwoPrices } from '../../ui/index.ts';
import { Both } from '../kit/Both.tsx';
import { today } from './expenses.ts';
import { NewExpense } from './NewExpense.tsx';
import { Suppliers } from './Suppliers.tsx';
import './expenses.css';

function Today() {
  const { state } = useTill();
  const { rows, sum, lira } = today(state.spent, useNow(state));
  return (
    <Card
      title="مصاريف اليوم"
      side={
        <b className="expenses__sum">
          <TwoPrices other={lbp(lira)}>{usd(sum)}</TwoPrices>
        </b>
      }
    >
      {rows.length > 0 ? (
        <Facts
          rows={rows.map((x, i) => ({
            id: rows.length - i,
            label: x.kind,
            value: <Both cents={x.amount} rate={x.rate} />,
          }))}
        />
      ) : (
        <p className="mh-meta">ما في مصاريف اليوم</p>
      )}
    </Card>
  );
}

export default function Expenses() {
  return (
    <div className="cards">
      <NewExpense />
      <Today />
      <Suppliers />
    </div>
  );
}
