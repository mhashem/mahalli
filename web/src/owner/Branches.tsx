import { useState } from 'react';
import { Loaded, Problem } from '../app/Loaded.tsx';
import { go } from '../app/router.tsx';
import { useSession } from '../app/session.tsx';
import { useToast } from '../app/ToastHost.tsx';
import type { Fetched } from '../app/useFetch.ts';
import { useSending } from '../app/useSending.ts';
import { Button, Card, Chips, Empty, Field, Icon, ListRow, Sheet } from '../ui/index.ts';
import { AddTill } from './AddTill.tsx';
import { BranchPage } from './BranchPage.tsx';
import { openingOf, OpeningFields, startOpening } from './Opening.tsx';
import { Page } from './Page.tsx';
import { branchLine, seen } from './text.ts';
import type { Branch, Me } from './types.ts';

interface BranchesProps {
  /** `[]`, `[id]`, or `[id, 'till']` */
  parts: string[];
  branches: Fetched<Branch[]>;
}
export function Branches({ parts: [id, inside], branches }: BranchesProps) {
  if (!id) return <All branches={branches} />;
  const found = branches.data?.find((b) => b.id === id);
  if (found && inside === 'till') return <AddTill key={id} branch={found} onChange={branches.reload} />;
  if (found)
    return (
      <BranchPage
        key={id}
        branch={found}
        onChange={(now) => branches.put((branches.data ?? []).map((b) => (b.id === now.id ? now : b)))}
        onTills={branches.reload}
      />
    );
  return (
    <Page title="الفروع" back="/owner/branches">
      <Loaded from={branches}>
        {() => (
          <Card>
            <Empty icon="shop" title="ما لقينا هالفرع" hint="يمكن مش معطى إلك. اسأل صاحب المحل." />
          </Card>
        )}
      </Loaded>
    </Page>
  );
}

function All({ branches }: { branches: Fetched<Branch[]> }) {
  const { me } = useSession<Me>();
  const [adding, setAdding] = useState(false);
  return (
    <Page
      title="الفروع"
      side={
        me.user.role === 'owner' && (
          <Button kind="action" onClick={() => setAdding(true)}>
            فرع جديد
          </Button>
        )
      }
    >
      <Loaded from={branches}>
        {(all) => (
          <>
            <Card flush>
              {all.map((b) => (
                <ListRow
                  key={b.id}
                  title={b.name}
                  meta={
                    <>
                      {branchLine(b)}
                      {b.active && b.devices > 0 && <span className="own-line">{seen(b.lastSeenAt)}</span>}
                    </>
                  }
                  value={<Icon name="forward" />}
                  onPick={() => go(`/owner/branches/${b.id}`)}
                />
              ))}
              {all.length === 0 && <Empty title="ما في فرع إلك بعد" hint="اسأل صاحب المحل ليعطيك فرعك." />}
            </Card>
            {adding && (
              <NewBranch
                others={all}
                onClose={() => setAdding(false)}
                onDone={(b) => {
                  branches.put([...all, b]);
                  go(`/owner/branches/${b.id}`);
                }}
              />
            )}
          </>
        )}
      </Loaded>
    </Page>
  );
}

interface NewBranchProps {
  others: Branch[];
  onClose: () => void;
  onDone: (added: Branch) => void;
}
function NewBranch({ others, onClose, onDone }: NewBranchProps) {
  const { send } = useSession();
  const say = useToast();
  const [name, setName] = useState('');
  const [area, setArea] = useState('');
  const [opening, setOpening] = useState(startOpening);
  const [from, setFrom] = useState(others[0]?.id ?? '');
  const [checked, setChecked] = useState(false);
  const { wrong, values } = openingOf(opening);
  const adding = useSending(async () => {
    const body = { name, area, ...values, ...(from && { copyItemsFrom: from }) };
    const added = await send<Branch>('POST', '/branches', body);
    say(`فتحنا فرع ${added.name}. باقي تربط كاستو.`);
    onDone(added);
  });
  const add = () => {
    setChecked(true);
    if (name.trim() && Object.keys(wrong).length === 0) adding.run();
  };
  const copies = [...others.map((b) => ({ id: b.id, label: b.name })), { id: '', label: 'لأ، بلّش فاضي' }];
  return (
    <Sheet title="فرع جديد" onClose={onClose}>
      <Field
        label="اسم الفرع"
        maxLength={80}
        focusHere
        value={name}
        onChange={setName}
        error={checked && !name.trim() ? 'اكتب اسم الفرع' : undefined}
      />
      <Field label="وين؟" hint="مش ضروري" maxLength={80} value={area} onChange={setArea} />
      <p className="own-ask">منجيب البضاعة وأسعارها من فرع تاني؟</p>
      <Chips label="من وين البضاعة" look="fill" options={copies} value={from} onChange={setFrom} />
      <OpeningFields
        value={opening}
        onChange={(change) => setOpening({ ...opening, ...change })}
        wrong={checked ? wrong : {}}
      />
      <Problem text={adding.error?.message} />
      <Button kind="main" disabled={adding.busy} onClick={add}>
        افتح الفرع
      </Button>
    </Sheet>
  );
}
