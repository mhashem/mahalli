import { useState } from 'react';
import { Loaded, Problem } from '../app/Loaded.tsx';
import { go } from '../app/router.tsx';
import { useSession } from '../app/session.tsx';
import { useToast } from '../app/ToastHost.tsx';
import { useFetch } from '../app/useFetch.ts';
import { useSending } from '../app/useSending.ts';
import { usd } from '../domain/money.ts';
import { Button, Card, Field, KpiStrip, Sheet, Switch } from '../ui/index.ts';
import { Devices } from './Devices.tsx';
import { NeedsLook } from './NeedsLook.tsx';
import { Page } from './Page.tsx';
import type { Branch, Me, Summary } from './types.ts';

interface BranchPageProps {
  branch: Branch;
  onChange: (now: Branch) => void;
  /** Its tills are not the same any more */
  onTills: () => void;
}
export function BranchPage({ branch, onChange, onTills }: BranchPageProps) {
  const { me } = useSession<Me>();
  const today = useFetch<Summary>(`/reports/summary?branch=${branch.id}`);
  return (
    <Page title={branch.name} back="/owner/branches">
      <Loaded from={today}>
        {(s) => (
          <KpiStrip
            items={[
              { label: 'بعنا اليوم', value: usd(s.sales) },
              { label: 'الربح', value: usd(s.profit) },
              { label: 'الفواتير', value: String(s.count) },
            ]}
          />
        )}
      </Loaded>
      <div className="own-two">
        <div className="own-stack own-stack--cards">
          <Devices branch={branch} onChange={onTills} />
          <Button kind="white" onClick={() => go(`/owner/reports?branch=${branch.id}`)}>
            شوف تقارير هالفرع
          </Button>
          {me.user.role === 'owner' && <Settings branch={branch} onChange={onChange} />}
        </div>
        {branch.active && <NeedsLook branch={branch.id} named={false} />}
      </div>
    </Page>
  );
}

function Settings({ branch, onChange }: { branch: Branch; onChange: (now: Branch) => void }) {
  const { send } = useSession();
  const say = useToast();
  const [editing, setEditing] = useState(false);
  const turning = useSending(async (active: boolean, undo?: () => void) => {
    onChange(await send<Branch>('PATCH', `/branches/${branch.id}`, { active }));
    say(active ? `رجع فرع ${branch.name} يشتغل` : `توقّف فرع ${branch.name}`, undo);
  });
  const turn = (active: boolean) => turning.run(active, () => turning.run(!active));
  return (
    <Card>
      <Switch checked={branch.active} disabled={turning.busy} onChange={turn}>
        الفرع شغّال
      </Switch>
      <Problem text={turning.error?.message} />
      <Button onClick={() => setEditing(true)}>غيّر الاسم أو المكان</Button>
      {editing && <Rename branch={branch} onClose={() => setEditing(false)} onDone={onChange} />}
    </Card>
  );
}

interface RenameProps {
  branch: Branch;
  onClose: () => void;
  onDone: (now: Branch) => void;
}
function Rename({ branch, onClose, onDone }: RenameProps) {
  const { send } = useSession();
  const say = useToast();
  const [name, setName] = useState(branch.name);
  const [area, setArea] = useState(branch.area);
  const saving = useSending(async () => {
    onDone(await send<Branch>('PATCH', `/branches/${branch.id}`, { name, area }));
    say('انحفظ');
    onClose();
  });
  const missing = !name.trim();
  return (
    <Sheet title={branch.name} onClose={onClose}>
      <Field
        label="اسم الفرع"
        maxLength={80}
        focusHere
        value={name}
        onChange={setName}
        error={missing ? 'اكتب اسم الفرع' : undefined}
      />
      <Field label="وين؟" maxLength={80} value={area} onChange={setArea} />
      <Problem text={saving.error?.message} />
      <Button kind="main" disabled={saving.busy || missing} onClick={() => saving.run()}>
        احفظ
      </Button>
    </Sheet>
  );
}
