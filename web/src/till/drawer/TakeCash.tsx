import { useState } from 'react';
import { useNow } from '../../app/useNow.ts';
import { useTill } from '../../app/useTill.ts';
import { MAX_NAME } from '../../domain/limits.ts';
import { cash as cashText, type Cash } from '../../domain/money.ts';
import { expected } from '../../domain/state.ts';
import { Button, Card, Facts, Field, Money } from '../../ui/index.ts';
import { NotesWorth } from '../kit/Both.tsx';
import { MoneySheet } from '../kit/MoneySheet.tsx';
import { useWrite } from '../kit/useWrite.ts';
import { clock } from '../receipt/text.ts';
import { both, shortage } from './count.ts';
import { Shortage } from './Shortage.tsx';

/** What stays in the drawer, or a clear word instead of a number below zero. */
function Rest({ took }: { took: Cash }) {
  const there = expected(useTill().state.drawer);
  const lacks = shortage(there, took);
  if (lacks.u || lacks.l) return <Shortage out={took} />;
  return (
    <p>
      بيبقى بالصندوق <Money>{both({ u: there.u - took.u, l: there.l - took.l })}</Money>
    </p>
  );
}

/** The owner takes money home. It is not an expense, so it does not lower the profit. */
export function TakeCash() {
  const { state } = useTill();
  const { rate } = state;
  const { write } = useWrite();
  const [open, setOpen] = useState(false);
  const [note, setNote] = useState('');
  const close = () => {
    setOpen(false);
    setNote('');
  };
  return (
    <>
      <Button wide className="save" onClick={() => setOpen(true)}>
        سحب من الصندوق
      </Button>
      {open && (
        <MoneySheet
          title="سحب من الصندوق"
          labels={['دولار', 'ليرة']}
          rate={rate}
          action="سجّل السحب"
          renderOutcome={(took) => <Rest took={took ?? { u: 0, l: 0 }} />}
          onDone={(took) => {
            close();
            void write(
              { type: 'cashTaken', tookU: took.u, tookL: took.l, note: note.trim(), rate },
              `انسحب من الصندوق: ${cashText(took)}`,
            );
          }}
          onClose={close}
        >
          <Field label="ملاحظة (إذا بدّك)" value={note} onChange={setNote} maxLength={MAX_NAME} />
        </MoneySheet>
      )}
    </>
  );
}

/** What was taken out since midnight, the newest first. */
export function TakenToday() {
  const { state } = useTill();
  const from = new Date(useNow(state)).setHours(0, 0, 0, 0);
  const rows = state.taken.filter((x) => x.at >= from).toReversed();
  if (rows.length === 0) return null;
  return (
    <Card title="سحبنا اليوم">
      <Facts
        rows={rows.map((x, i) => ({
          id: rows.length - i,
          label: [x.note, `\u2066${clock(x.at)}\u2069`].filter(Boolean).join(' · '),
          value: <NotesWorth of={x} rate={x.rate} />,
        }))}
      />
    </Card>
  );
}
