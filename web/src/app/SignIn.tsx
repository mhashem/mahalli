import { useState, type ReactNode } from 'react';
import { call } from '../data/api.ts';
import { Button, Card, Field, Logo } from '../ui/index.ts';
import type { WayIn } from './session.tsx';
import { useSending } from './useSending.ts';
import './app.css';

/** Phone and password. `children` go under the form: the way to sign up. */
export function SignIn({
  title,
  door,
  ended,
  enter,
  children,
}: WayIn & { title: string; children?: ReactNode }) {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const going = useSending(async () =>
    enter(await call('POST', `${door}/login`, { body: { phone, password } })),
  );
  const wrong = going.error?.message ?? (ended ? 'خلصت الجلسة. فوت من جديد وبترجع لمحلّك.' : undefined);
  return (
    <main className="app-splash">
      <Logo size={96} />
      <h1>{title}</h1>
      <form
        className="app-signin"
        onSubmit={(e) => {
          e.preventDefault();
          going.run();
        }}
      >
        <Card>
          {wrong && (
            <p role="alert" className="mh-field__note--error">
              {wrong}
            </p>
          )}
          <Field
            label="رقم التلفون"
            type="tel"
            autoComplete="username"
            required
            focusHere
            value={phone}
            onChange={setPhone}
          />
          <Field
            label="كلمة السر"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={setPassword}
          />
          <Button kind="main" type="submit" wide disabled={going.busy}>
            فوت
          </Button>
        </Card>
      </form>
      {children}
    </main>
  );
}
