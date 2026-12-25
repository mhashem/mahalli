import { useState } from 'react';
import { useTill } from '../../app/useTill.ts';
import type { Shift } from '../../domain/state.ts';
import { Card, Facts, ListRow, Money } from '../../ui/index.ts';
import { useNames } from '../kit/names.ts';
import { clock, day } from '../receipt/text.ts';
import { Count } from './Count.tsx';
import { drawerRows, gap, gapText, seesNumbers, takenText } from './count.ts';
import { TakeCash, TakenToday } from './TakeCash.tsx';
import './drawer.css';

const LAST = 10;

function Result({ shift, sees }: { shift: Shift; sees: boolean }) {
  const text = gapText(gap(shift));
  if (!sees)
    return (
      <output className="drawer__result">
        <b>انحفظ العدّ</b>
        <span>صاحب المحل بيقارن.</span>
      </output>
    );
  return (
    <output className={`drawer__result drawer__result--${text ? 'wrong' : 'right'}`}>
      <b>{text ? 'الصندوق مش مزبوط' : 'الصندوق مزبوط'}</b>
      <span>{text ? <Money>{text}</Money> : 'كل شي متل ما لازم.'}</span>
    </output>
  );
}

/** Who counted, when, and whether it was right. For whoever may see the numbers. */
function Shifts({ shifts }: { shifts: Shift[] }) {
  const nameOf = useNames();
  if (shifts.length === 0) return null;
  return (
    <Card title="آخر الورديات">
      <div className="drawer__shifts">
        {shifts
          .slice(-LAST)
          .toReversed()
          .map((s) => {
            const text = gapText(gap(s));
            return (
              <ListRow
                key={`${s.at} ${s.by}`}
                title={nameOf(s.by)}
                meta={
                  <>
                    <bdi>{`${day(s.at)} ${clock(s.at)}`}</bdi>
                    {text && <b className="drawer__gap mh-danger">{text}</b>}
                    {takenText(s) && (
                      <span className="drawer__taken">
                        سحب من الصندوق: <Money>{takenText(s)}</Money>
                      </span>
                    )}
                  </>
                }
                value={text ? undefined : 'مزبوط'}
              />
            );
          })}
      </div>
    </Card>
  );
}

export default function Drawer() {
  const { state, user } = useTill();
  // by its time, so that it goes away when the closing is taken back
  const [closedAt, setClosedAt] = useState<number | null>(null);
  const closed = state.shifts.find((s) => s.at === closedAt);
  const sees = seesNumbers(user?.role ?? 'cashier', state.options);
  return (
    <div className="cards">
      <Count onTyping={() => setClosedAt(null)} onClosed={setClosedAt}>
        {closed && <Result shift={closed} sees={sees} />}
      </Count>
      <Card title="حركة الصندوق">
        {sees ? (
          <Facts
            rows={drawerRows(state.drawer).map((r) => ({ label: r.label, value: <Money>{r.value}</Money> }))}
          />
        ) : (
          <p>عدّ اللي بالصندوق متل ما هو. الأرقام بيشوفها صاحب المحل.</p>
        )}
        {user && user.role !== 'cashier' && <TakeCash />}
      </Card>
      {sees && <TakenToday />}
      {sees && <Shifts shifts={state.shifts} />}
    </div>
  );
}
