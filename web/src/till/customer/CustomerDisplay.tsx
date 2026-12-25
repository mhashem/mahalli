import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { fillScreen } from '../../app/install.ts';
import { cash, lbp, usd } from '../../domain/money.ts';
import { Logo, Money } from '../../ui/index.ts';
import { listenToTill, type ForCustomer } from './channel.ts';

function Lines({ lines }: Pick<ForCustomer, 'lines'>) {
  const list = useRef<HTMLUListElement>(null);
  // past the end is the end: the newest item is always in sight
  useEffect(() => {
    if (list.current) list.current.scrollTop = lines.length * 1000;
  }, [lines]);
  return (
    <ul ref={list} className="customer__lines">
      {lines.map((l) => (
        <li key={l.id}>
          <span>{`${l.name} × ${l.qty}`}</span>
          <b>
            <Money>{usd(l.sum)}</Money>
          </b>
        </li>
      ))}
    </ul>
  );
}

function Welcome() {
  return (
    <main className="customer customer--welcome">
      <Logo size={156} />
      <h1>أهلا وسهلا فيك</h1>
    </main>
  );
}

/** For a second screen that faces the customer. A tap fills the screen. */
export function CustomerDisplay() {
  const [show, setShow] = useState<ForCustomer | null>(null);
  useEffect(() => listenToTill(setShow), []);
  useEffect(() => {
    addEventListener('click', fillScreen);
    return () => removeEventListener('click', fillScreen);
  }, []);
  if (!show || show.lines.length === 0) return <Welcome />;
  const change = show.back && (show.back.u > 0 || show.back.l > 0) ? cash(show.back) : null;
  return (
    <main className="customer">
      <section className="customer__items" aria-labelledby="yours">
        <h1 id="yours">أغراضك</h1>
        <Lines lines={show.lines} />
      </section>
      <section className="customer__total" aria-label="المجموع">
        <p>المجموع</p>
        <p className="customer__usd" style={{ '--chars': usd(show.total).length - 2 } as CSSProperties}>
          <Money>{usd(show.total)}</Money>
        </p>
        <p className="customer__lira">
          <Money>{lbp(show.lira)}</Money>
        </p>
        {change && (
          <p className="customer__back">
            رجّعنالك <Money>{change}</Money>
          </p>
        )}
        <p className="customer__bye">{show.finished ? 'الله معك، ونطرينك' : 'أهلا وسهلا فيك'}</p>
      </section>
    </main>
  );
}
