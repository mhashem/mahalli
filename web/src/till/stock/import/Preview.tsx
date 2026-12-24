import { usd } from '../../../domain/money.ts';
import { Button, Card, Empty, ListRow, Money, Select } from '../../../ui/index.ts';
import { useMore } from '../../kit/More.tsx';
import type { Column, Guess } from './columns.ts';
import type { Plan, Ready, Unread } from './plan.ts';

const NAMES: { id: Column; label: string }[] = [
  { id: 'name', label: 'الاسم' },
  { id: 'price', label: 'سعر البيع بالدولار' },
  { id: 'priceL', label: 'سعر البيع بالليرة' },
  { id: 'cost', label: 'الكلفة بالدولار' },
  { id: 'costL', label: 'الكلفة بالليرة' },
  { id: 'stock', label: 'الباقي (جرد)' },
  { id: 'min', label: 'نبّهني لما يوصل لـ' },
  { id: 'barcode', label: 'barcode' },
  { id: 'cat', label: 'الرف' },
  { id: 'skip', label: 'ما بدنا ياه' },
];

export interface PreviewProps {
  rows: string[][];
  guess: Guess;
  plan: Plan;
  saving: boolean;
  onColumn: (at: number, to: Column) => void;
  onSave: () => void;
  onAgain: () => void;
}

/** The name of a column and the first things in it, so one knows which one it is. */
function sample(rows: string[][], head: number, at: number): string {
  const name = rows[head]?.[at];
  const values = rows.slice(head + 1).flatMap((r) => r[at] || []);
  return [...(name ? [name] : []), ...values.slice(0, name ? 1 : 2)].join('، ').slice(0, 60);
}

function Columns({ rows, guess: { head, columns }, onColumn }: PreviewProps) {
  return (
    <Card title="شو بكل عمود">
      <div className="import__columns">
        {columns.map((column, at) => (
          <Select
            // oxlint-disable-next-line react/no-array-index-key -- a column has nothing but its place
            key={at}
            label={`العمود ${at + 1}`}
            hint={sample(rows, head, at)}
            options={NAMES}
            value={column}
            onChange={(to) => onColumn(at, to)}
          />
        ))}
      </div>
    </Card>
  );
}

function Missed({ rows }: { rows: Unread[] }) {
  const { shown, more } = useMore(rows, 20);
  if (rows.length === 0) return null;
  return (
    <Card title={`ما قدرنا نقراهن (${rows.length})`}>
      <ul className="import__unread">
        {shown.map((u) => (
          <li key={u.row}>
            <b>{`السطر ${u.row}: ${u.why}`}</b>
            <span>{u.text}</span>
          </li>
        ))}
      </ul>
      {more}
    </Card>
  );
}

const KINDS: Record<Ready['kind'], string> = { new: 'جديد', changed: 'بيتغيّر', same: 'متل ما هو' };
function Found({ row }: { row: Ready }) {
  const { item, qty, kind, notes } = row;
  const says = [
    KINDS[kind],
    ...(item.cost ? [`الكلفة ${usd(item.cost)}`] : []),
    ...(qty === null ? [] : [`باقي ${qty}`]),
    ...(item.barcode ? [`\u2066${item.barcode}\u2069`] : []),
  ];
  return (
    <ListRow
      title={item.name}
      meta={
        <>
          {says.join(' · ')}
          {notes.map((n) => (
            <span key={n} className="import__note">
              {n}
            </span>
          ))}
        </>
      }
      value={<Money>{usd(item.price)}</Money>}
    />
  );
}
function Goods({ rows }: { rows: Ready[] }) {
  const { shown, more } = useMore(rows, 50);
  return (
    <Card title="الأغراض">
      <div className="import__goods">
        {shown.map((r) => (
          <Found key={r.row} row={r} />
        ))}
      </div>
      {more}
    </Card>
  );
}

function Summary({ ready, unread }: Plan) {
  const count = (kind: Ready['kind']) => ready.filter((r) => r.kind === kind).length;
  const [fresh, changed, same] = [count('new'), count('changed'), count('same')];
  return (
    <Card tone="ink">
      <ul className="import__summary">
        <li>{`${fresh} غرض جديد`}</li>
        {changed > 0 && <li>{`${changed} بيتغيّر`}</li>}
        {same > 0 && <li>{`${same} متل ما هو`}</li>}
        {unread.length > 0 && <li>{`${unread.length} ما قدرنا نقراهن`}</li>}
      </ul>
    </Card>
  );
}

/** What was understood of a sheet, what was not, and a way to put it right, before anything is saved. */
export function Preview(props: PreviewProps) {
  const { plan, saving, onSave, onAgain } = props;
  const count = plan.ready.filter((r) => r.kind !== 'same').length;
  const nothing = plan.ready.length === 0;
  return (
    <div className="import">
      <div className="import__body">
        {nothing ? (
          <Card>
            <Empty
              title="ما لقينا أسماء مع أسعار"
              hint="تأكد إنّو في عمود للاسم وعمود للسعر، أو قلّنا تحت شو بكل عمود."
            />
          </Card>
        ) : (
          <Summary {...plan} />
        )}
        <Columns {...props} />
        <Missed rows={plan.unread} />
        {!nothing && <Goods rows={plan.ready} />}
      </div>
      <div className="import__save">
        <Button onClick={onAgain}>جرّب غيرها</Button>
        <Button kind="action" className="save" disabled={count === 0 || saving} onClick={onSave}>
          {saving ? 'عم نحفظ…' : `احفظ ${count} غرض`}
        </Button>
      </div>
    </div>
  );
}
