import { useState } from 'react';
import { canFillScreen, fillScreen, isApp, useInstall } from '../../app/install.ts';
import { useNewVersion } from '../../app/useNewVersion.ts';
import { useTill } from '../../app/useTill.ts';
import { Button, Logo, PersonButton, PinPad } from '../../ui/index.ts';
import { openCustomerDisplay } from '../customer/channel.ts';
import { lastUser } from '../settings.ts';
import { usePin } from './usePin.ts';

/** What one does before the day starts, away from any sale. */
function Tools() {
  const move = useNewVersion();
  const { install } = useInstall();
  return (
    <div className="login__tools">
      {move && <Button onClick={move}>في نسخة جديدة، حدّث</Button>}
      {install && !isApp() && <Button onClick={() => void install()}>نزّله على هالجهاز</Button>}
      {canFillScreen() && <Button onClick={fillScreen}>كل الشاشة</Button>}
      <Button onClick={openCustomerDisplay}>شاشة الزبون</Button>
    </div>
  );
}

/** Nobody can sign in yet: right after enrolling, or because no one has a PIN. */
function Nobody() {
  const { connection, syncNow } = useTill();
  const waiting = connection.status === 'connecting';
  return (
    <>
      <output className="login__nobody">
        {waiting
          ? 'عم نجيب محلّك…'
          : connection.status === 'online'
            ? 'ما حدا إلو رقم سرّي بعد. حطّه من صفحة صاحب المحل.'
            : 'بدنا إنترنت أول مرة بس، لنجيب محلّك.'}
      </output>
      {!waiting && (
        <Button kind="sun" onClick={() => void syncNow()}>
          جرّب هلّق
        </Button>
      )}
    </>
  );
}

export function Login() {
  const { people } = useTill();
  const pin = usePin();
  const [chosen, setChosen] = useState(lastUser);
  const person = people.find((p) => p.id === chosen) ?? people[0];
  return (
    <main className="login">
      <Logo />
      <h1>مين عم يشتغل؟</h1>
      {person ? (
        <>
          <div className="mh-people">
            {people.map((p) => (
              <PersonButton key={p.id} name={p.name} chosen={p === person} onPick={() => setChosen(p.id)} />
            ))}
          </div>
          <PinPad
            key={person.id}
            focusHere
            disabled={pin.disabled}
            message={pin.message}
            onDone={(digits) => pin.try(person.id, digits)}
          />
        </>
      ) : (
        <Nobody />
      )}
      <Tools />
    </main>
  );
}
