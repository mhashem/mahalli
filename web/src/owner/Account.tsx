import { useState } from 'react';
import { Problem } from '../app/Loaded.tsx';
import { useSession } from '../app/session.tsx';
import { useToast } from '../app/ToastHost.tsx';
import { useSending } from '../app/useSending.ts';
import { Button, Card, Facts, Field, Sheet } from '../ui/index.ts';
import { Page } from './Page.tsx';
import { SummaryHour } from './SummaryHour.tsx';
import { ROLES, subscription } from './text.ts';
import type { Me } from './types.ts';

export function Account() {
  const { me, signOut } = useSession<Me>();
  const [changing, setChanging] = useState(false);
  const leaving = useSending(signOut);
  const { title, text } = subscription(me.subscription);
  return (
    <Page title="حسابي">
      <div className="own-narrow">
        <Card>
          <Facts
            rows={[
              { label: 'المحل', value: me.account.name },
              { label: 'الاسم', value: `${me.user.name}، ${ROLES[me.user.role]}` },
            ]}
          />
        </Card>
        {me.user.role === 'owner' && (
          <Card title="الاشتراك" tone={me.subscription.status === 'late' ? 'sun' : 'surface'}>
            <p className="mh-amount-kpi">{title}</p>
            <p>{text}</p>
          </Card>
        )}
        <SummaryHour />
        <Button kind="white" onClick={() => setChanging(true)}>
          غيّر كلمة السر
        </Button>
        <Problem text={leaving.error?.message} />
        <Button kind="white" disabled={leaving.busy} onClick={() => leaving.run()}>
          اطلع
        </Button>
        {changing && <Password onClose={() => setChanging(false)} />}
      </div>
    </Page>
  );
}

function Password({ onClose }: { onClose: () => void }) {
  const { send } = useSession();
  const say = useToast();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [checked, setChecked] = useState(false);
  const short = [...next].length < 8;
  const saving = useSending(async () => {
    await send('POST', '/me/password', { current, next });
    say('تغيّرت كلمة السر. باقي الأجهزة بدها تفوت من جديد.');
    onClose();
  });
  const save = () => {
    setChecked(true);
    if (current && !short) saving.run();
  };
  return (
    <Sheet title="غيّر كلمة السر" onClose={onClose}>
      <Field
        label="كلمة السر هلّق"
        type="password"
        autoComplete="current-password"
        focusHere
        value={current}
        onChange={setCurrent}
        error={checked && !current ? 'اكتب كلمة السر يلي عم تفوت فيها' : undefined}
      />
      <Field
        label="كلمة السر الجديدة"
        type="password"
        autoComplete="new-password"
        hint="8 أحرف أو أكتر"
        value={next}
        onChange={setNext}
        error={checked && short ? 'اكتب 8 أحرف أو أكتر' : undefined}
      />
      <Problem text={saving.error?.message} />
      <Button kind="main" disabled={saving.busy} onClick={save}>
        احفظ
      </Button>
    </Sheet>
  );
}
