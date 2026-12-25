import { useState } from 'react';
import { Loaded, Problem } from '../app/Loaded.tsx';
import { useSession } from '../app/session.tsx';
import { useToast } from '../app/ToastHost.tsx';
import { useFetch } from '../app/useFetch.ts';
import { useSending } from '../app/useSending.ts';
import { Button, Card, Empty, Facts, Sheet, Switch } from '../ui/index.ts';
import { Page } from './Page.tsx';
import { bodyOf, formOf, PersonFields, wrongIn } from './PersonFields.tsx';
import { isPin, PinField } from './PinField.tsx';
import { phone, ROLES } from './text.ts';
import type { Branch, Me, User } from './types.ts';

type Change = Partial<Pick<User, 'active' | 'branchIds'>> & { pin?: string };
/** Changes them, and says what happened with a way back. */
function useChange(user: User, onChange: (now: User) => void) {
  const { send } = useSession();
  const say = useToast();
  return useSending(async (change: Change, said: string, undo?: () => void) => {
    onChange(await send<User>('PATCH', `/users/${user.id}`, change));
    say(said, undo);
  });
}

export function Person({ id, branches }: { id: string; branches: Branch[] }) {
  const users = useFetch<User[]>('/users');
  const user = users.data?.find((u) => u.id === id);
  const put = (now: User) => users.put((users.data ?? []).map((u) => (u.id === now.id ? now : u)));
  return (
    <Page title={user?.name ?? 'الموظفين'} back="/owner/people">
      <Loaded from={users}>
        {() =>
          user ? (
            <div className="own-narrow">
              <About user={user} onChange={put} />
              <Reach user={user} branches={branches} onChange={put} />
              <Working user={user} onChange={put} />
            </div>
          ) : (
            <Card>
              <Empty title="ما لقينا هالشخص" />
            </Card>
          )
        }
      </Loaded>
    </Page>
  );
}

interface PartProps {
  user: User;
  onChange: (now: User) => void;
}
function About({ user, onChange }: PartProps) {
  const [open, setOpen] = useState<'pin' | 'edit' | null>(null);
  const close = () => setOpen(null);
  return (
    <Card>
      <Facts
        rows={[
          { label: 'شو بيعمل', value: ROLES[user.role] },
          ...(user.phone ? [{ label: 'التلفون', value: <bdi>{phone(user.phone)}</bdi> }] : []),
          { label: 'رقم سرّي للكاسة', value: user.hasPin ? 'عندو' : 'ما عندو' },
        ]}
      />
      <Button onClick={() => setOpen('edit')}>غيّر المعلومات</Button>
      <Button onClick={() => setOpen('pin')}>رقم سرّي جديد</Button>
      {open === 'edit' && <Edit user={user} onChange={onChange} onClose={close} />}
      {open === 'pin' && <NewPin user={user} onChange={onChange} onClose={close} />}
    </Card>
  );
}

function Reach({ user, branches, onChange }: PartProps & { branches: Branch[] }) {
  const changing = useChange(user, onChange);
  if (user.role === 'owner')
    return (
      <Card title="وين بيشتغل؟">
        <p>بيوصل لكل الفروع</p>
      </Card>
    );
  const turn = (b: Branch, on: boolean) => {
    const before = user.branchIds;
    const branchIds = on ? [...before, b.id] : before.filter((id) => id !== b.id);
    const said = on ? `صار فيه يفوت عـ«${b.name}»` : `ما بقى يفوت عـ«${b.name}»`;
    changing.run({ branchIds }, said, () => changing.run({ branchIds: before }, 'رجّعناها متل ما كانت'));
  };
  return (
    <Card title="وين بيشتغل؟">
      {branches.map((b) => (
        <Switch
          key={b.id}
          checked={user.branchIds.includes(b.id)}
          disabled={changing.busy}
          onChange={(on) => turn(b, on)}
        >
          {b.name}
        </Switch>
      ))}
      <Problem text={changing.error?.message} />
      <p className="mh-meta">الكاسة بتعرف بالتغيير أول ما تتصل.</p>
    </Card>
  );
}

function Working({ user, onChange }: PartProps) {
  const { me } = useSession<Me>();
  const changing = useChange(user, onChange);
  if (user.id === me.user.id) return null; // nobody locks themselves out by mistake
  const turn = (active: boolean) => {
    const said = active ? `رجع ${user.name} عالشغل` : `ما بقى ${user.name} يقدر يفوت`;
    changing.run({ active }, said, () => changing.run({ active: !active }, 'رجّعناها متل ما كانت'));
  };
  return (
    <Card>
      <Switch checked={user.active} disabled={changing.busy} onChange={turn}>
        بعدو بالشغل
      </Switch>
      <Problem text={changing.error?.message} />
    </Card>
  );
}

function Edit({ user, onChange, onClose }: PartProps & { onClose: () => void }) {
  const { me, send } = useSession<Me>();
  const say = useToast();
  const [form, setForm] = useState(() => formOf(user));
  const [checked, setChecked] = useState(false);
  const wrong = wrongIn(form, user);
  const saving = useSending(async () => {
    onChange(await send<User>('PATCH', `/users/${user.id}`, bodyOf(form)));
    say('انحفظ');
    onClose();
  });
  const save = () => {
    setChecked(true);
    if (Object.keys(wrong).length === 0) saving.run();
  };
  return (
    <Sheet title={user.name} onClose={onClose}>
      <PersonFields
        form={form}
        onChange={(change) => setForm({ ...form, ...change })}
        wrong={checked ? wrong : {}}
        self={user.id === me.user.id}
        was={user}
      />
      <Problem text={saving.error?.message} />
      <Button kind="main" disabled={saving.busy} onClick={save}>
        احفظ
      </Button>
    </Sheet>
  );
}

function NewPin({ user, onChange, onClose }: PartProps & { onClose: () => void }) {
  const [pin, setPin] = useState('');
  const [checked, setChecked] = useState(false);
  const saving = useChange(user, (now) => {
    onChange(now);
    onClose();
  });
  const save = () => {
    setChecked(true);
    if (isPin(pin)) saving.run({ pin }, `تغيّر الرقم السرّي. خبّرو لـ${user.name}.`);
  };
  return (
    <Sheet title="رقم سرّي جديد" onClose={onClose}>
      <PinField focusHere value={pin} onChange={setPin} checked={checked} />
      <Problem text={saving.error?.message} />
      <Button kind="main" disabled={saving.busy} onClick={save}>
        احفظ
      </Button>
    </Sheet>
  );
}
