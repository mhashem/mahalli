import { useState } from 'react';
import { Loaded, Problem } from '../app/Loaded.tsx';
import { go } from '../app/router.tsx';
import { useSession } from '../app/session.tsx';
import { useToast } from '../app/ToastHost.tsx';
import { useFetch, type Fetched } from '../app/useFetch.ts';
import { useSending } from '../app/useSending.ts';
import { Button, Card, Icon, ListRow, Sheet, Switch } from '../ui/index.ts';
import { Page } from './Page.tsx';
import { bodyOf, PersonFields, startPerson, wrongIn, type PersonForm } from './PersonFields.tsx';
import { reaches, ROLES } from './text.ts';
import type { Branch, User } from './types.ts';

export function People({ branches }: { branches: Fetched<Branch[]> }) {
  const users = useFetch<User[]>('/users');
  const [adding, setAdding] = useState(false);
  const all = branches.data ?? [];
  const row = (u: User) => (
    <ListRow
      key={u.id}
      title={u.name}
      meta={
        <>
          {ROLES[u.role]}، {reaches(u, all)}
          {u.active && !u.hasPin && <span className="own-line">ما عندو رقم سرّي للكاسة</span>}
        </>
      }
      value={<Icon name="forward" />}
      onPick={() => go(`/owner/people/${u.id}`)}
    />
  );
  return (
    <Page
      title="الموظفين"
      side={
        <Button kind="action" onClick={() => setAdding(true)}>
          موظف جديد
        </Button>
      }
    >
      <Loaded from={users}>
        {(list) => {
          const gone = list.filter((u) => !u.active);
          return (
            <>
              <Card flush>{list.filter((u) => u.active).map(row)}</Card>
              {gone.length > 0 && <h2 className="mh-section">تركوا الشغل</h2>}
              {gone.length > 0 && <Card flush>{gone.map(row)}</Card>}
            </>
          );
        }}
      </Loaded>
      {adding && <NewPerson branches={all.filter((b) => b.active)} onClose={() => setAdding(false)} />}
    </Page>
  );
}

function NewPerson({ branches, onClose }: { branches: Branch[]; onClose: () => void }) {
  const { send } = useSession();
  const say = useToast();
  const [form, setForm] = useState<PersonForm>(startPerson);
  // with one branch there is nothing to choose
  const [branchIds, setBranchIds] = useState(branches.length === 1 ? branches.map((b) => b.id) : []);
  const [checked, setChecked] = useState(false);
  const wrong = wrongIn(form);
  const adding = useSending(async () => {
    const reach = form.role === 'owner' ? [] : branchIds;
    const user = await send<User>('POST', '/users', { ...bodyOf(form), branchIds: reach });
    say(`صار ${user.name} بالمحل`);
    go(`/owner/people/${user.id}`);
  });
  const add = () => {
    setChecked(true);
    if (Object.keys(wrong).length === 0) adding.run();
  };
  const turn = (id: string, on: boolean) =>
    setBranchIds((ids) => (on ? [...ids, id] : ids.filter((x) => x !== id)));
  return (
    <Sheet title="موظف جديد" onClose={onClose}>
      <PersonFields
        form={form}
        onChange={(change) => setForm({ ...form, ...change })}
        wrong={checked ? wrong : {}}
        withPin
      />
      {form.role !== 'owner' && branches.length > 1 && (
        <fieldset className="own-stack">
          <legend className="own-ask">وين بيشتغل؟</legend>
          {branches.map((b) => (
            <Switch key={b.id} checked={branchIds.includes(b.id)} onChange={(on) => turn(b.id, on)}>
              {b.name}
            </Switch>
          ))}
        </fieldset>
      )}
      <Problem text={adding.error?.message} />
      <Button kind="main" disabled={adding.busy} onClick={add}>
        زيد الموظف
      </Button>
    </Sheet>
  );
}
