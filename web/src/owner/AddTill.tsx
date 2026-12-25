import { useEffect, useState } from 'react';
import { Loaded, Problem } from '../app/Loaded.tsx';
import { go } from '../app/router.tsx';
import { useSession } from '../app/session.tsx';
import { useToast } from '../app/ToastHost.tsx';
import { useFetch } from '../app/useFetch.ts';
import { useSending } from '../app/useSending.ts';
import { Button, Card, DoneMark, Field } from '../ui/index.ts';
import { Page } from './Page.tsx';
import { isPin, PinField } from './PinField.tsx';
import { Qr } from './Qr.tsx';
import type { Branch, Device, Me, User } from './types.ts';

interface Enrolled {
  device: Device;
  token: string;
}
interface AddTillProps {
  branch: Branch;
  /** The branch has one more */
  onChange: () => void;
}
/** Where a sign up leads: a shop of no use yet becomes a till that sells. */
export function AddTill({ branch, onChange }: AddTillProps) {
  const { me } = useSession<Me>();
  const [enrolled, setEnrolled] = useState<Enrolled | null>(null);
  const done = (e: Enrolled) => {
    setEnrolled(e);
    onChange();
  };
  const Ask = me.user.role === 'owner' ? AskOwner : Form;
  return (
    <Page title="اربط الكاسة" back={`/owner/branches/${branch.id}`}>
      <div className="own-narrow">
        {enrolled ? (
          <Code {...enrolled} branch={branch} />
        ) : (
          <Ask branch={branch} asksPin={false} onDone={done} />
        )}
      </div>
    </Page>
  );
}

interface FormProps {
  branch: Branch;
  /** Nobody has a PIN there yet, so nobody could sell */
  asksPin: boolean;
  onDone: (enrolled: Enrolled) => void;
}
const canSell = (u: User, branch: Branch) =>
  u.active && u.hasPin && (u.role === 'owner' || u.branchIds.includes(branch.id));

function AskOwner({ branch, onDone }: FormProps) {
  const users = useFetch<User[]>('/users');
  return (
    <Loaded from={users}>
      {(all) => <Form branch={branch} onDone={onDone} asksPin={!all.some((u) => canSell(u, branch))} />}
    </Loaded>
  );
}

function Form({ branch, asksPin, onDone }: FormProps) {
  const { me, send } = useSession<Me>();
  const [name, setName] = useState(branch.devices > 0 ? `الكاسة ${branch.devices + 1}` : 'الكاسة');
  const [pin, setPin] = useState('');
  const [checked, setChecked] = useState(false);
  const making = useSending(async () => {
    if (asksPin) await send('PATCH', `/users/${me.user.id}`, { pin });
    onDone(await send<Enrolled>('POST', `/branches/${branch.id}/devices`, { name }));
  });
  const ready = name.trim() !== '' && (!asksPin || isPin(pin));
  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        setChecked(true);
        if (ready) making.run();
      }}
    >
      <Card>
        <p>الكاسة هي التلفون أو التابلت أو الكمبيوتر يلي بتبيع عليه بـ«{branch.name}».</p>
        <Field
          label="شو منسمّيها؟"
          maxLength={80}
          value={name}
          onChange={setName}
          error={checked && !name.trim() ? 'اكتب اسم للكاسة' : undefined}
        />
        {asksPin && (
          <PinField
            label="رقمك السرّي"
            hint="اختار 4 أرقام. فيهن بتفوت عالكاسة."
            value={pin}
            onChange={setPin}
            checked={checked}
          />
        )}
        <Problem text={making.error?.message} />
        <Button kind="main" type="submit" disabled={making.busy}>
          طلّع الكود
        </Button>
      </Card>
    </form>
  );
}

const LOOKS_AGAIN = 3000;
/** The token is only here and only now. The page notices by itself when the till comes. */
function Code({ device, token, branch }: Enrolled & { branch: Branch }) {
  const devices = useFetch<Device[]>(`/branches/${branch.id}/devices`);
  const { data, reload } = devices;
  const came = data?.some((d) => d.id === device.id && d.lastSeenAt !== null) ?? false;
  useEffect(() => {
    if (came) return;
    const timer = setInterval(reload, LOOKS_AGAIN);
    return () => clearInterval(timer);
  }, [came, reload]);
  if (came)
    return (
      <Card tone="ok">
        <output className="own-came">
          <DoneMark size={88} />
          <b className="mh-title">ارتبطت الكاسة</b>
          <span>صارت جاهزة. بيع أول بيعة.</span>
        </output>
        <Button kind="done" onClick={() => go('/owner')}>
          خلصنا
        </Button>
      </Card>
    );
  const link = `${location.origin}/#enroll=${encodeURIComponent(token)}`;
  return (
    <>
      <Card title="رح تبيع من هالجهاز؟">
        <a className="mh-btn mh-btn--main" href={link}>
          افتح الكاسة هون
        </a>
      </Card>
      <Card title="رح تبيع من جهاز تاني؟">
        <p>افتح الكاميرا عالجهاز التاني، ووجّهها عهالمربّع.</p>
        <Qr label="كود الكاسة" text={link} />
        <p>ما فيه كاميرا؟ ابعتلو الرابط وافتحو عليه.</p>
        <SendLink link={link} />
      </Card>
      <output className="own-waiting">ناطرين الكاسة…</output>
      <p className="mh-meta">هالكود لجهاز واحد، وما بيبيّن غير هلّق. ما تعطيه لحدا برّات المحل.</p>
    </>
  );
}

function SendLink({ link }: { link: string }) {
  const say = useToast();
  const copy = () =>
    navigator.clipboard.writeText(link).then(
      () => say('انتسخ الرابط. لزقو برسالة للجهاز التاني.'),
      () => say('ما قدرنا ننسخو. استعمل المربّع.'),
    );
  const canShare = typeof navigator.share === 'function';
  // closing the phone's own list of apps is not a failure
  const share = () => navigator.share({ url: link }).catch(() => {});
  return (
    <Button kind="action" onClick={() => void (canShare ? share() : copy())}>
      {canShare ? 'ابعت الرابط' : 'انسخ الرابط'}
    </Button>
  );
}
