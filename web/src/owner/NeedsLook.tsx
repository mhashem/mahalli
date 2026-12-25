import { useState } from 'react';
import { Loaded } from '../app/Loaded.tsx';
import { go } from '../app/router.tsx';
import { useFetch } from '../app/useFetch.ts';
import { AlertRow, Button, Card } from '../ui/index.ts';
import type { Attention, Kind, Look } from './types.ts';

const KINDS: Record<Kind, { title: string; tone: 'danger' | 'debt' }> = {
  offline: { title: 'كاسات بلا اتصال', tone: 'danger' },
  short_drawer: { title: 'دروج ناقصة', tone: 'danger' },
  low_stock: { title: 'بضاعة قرّبت تخلص', tone: 'debt' },
  debt: { title: 'ديون طوّلت', tone: 'debt' },
};
const FIRST = 3;

/** What needs the owner, over all branches or in one. */
export function NeedsLook({ branch, named }: { branch?: string; named: boolean }) {
  const attention = useFetch<Attention>('/reports/attention');
  return (
    <Loaded from={attention}>
      {({ items, counts }) => {
        const here = items.filter((i) => !branch || i.branchId === branch);
        if (here.length === 0)
          return (
            <Card tone="ok">
              <p className="mh-section">كلو تمام. ريّح راسك.</p>
            </Card>
          );
        const kinds = (Object.keys(KINDS) as Kind[]).filter((kind) => here.some((i) => i.kind === kind));
        return (
          <section className="own-stack" aria-labelledby="needs-look">
            <h2 id="needs-look" className="mh-section">
              بدهن نظرة منك
            </h2>
            {kinds.map((kind) => (
              <Group
                key={kind}
                kind={kind}
                looks={here.filter((i) => i.kind === kind)}
                // the server names only the most urgent of each, over all branches
                count={branch ? undefined : counts[kind]}
                named={named}
                linked={!branch}
              />
            ))}
          </section>
        );
      }}
    </Loaded>
  );
}

interface GroupProps {
  kind: Kind;
  looks: Look[];
  count: number | undefined;
  named: boolean;
  linked: boolean;
}
function Group({ kind, looks, count = looks.length, named, linked }: GroupProps) {
  const [all, setAll] = useState(false);
  const { title, tone } = KINDS[kind];
  const action = (l: Look) =>
    linked && kind === 'offline'
      ? { label: 'شوف الكاسة', onClick: () => go(`/owner/branches/${l.branchId}`) }
      : undefined;
  return (
    <div className="own-stack">
      <h3 className="own-kind">
        {title} <span className="mh-meta">({count})</span>
      </h3>
      {(all ? looks : looks.slice(0, FIRST)).map((l, i) => (
        <AlertRow
          key={`${l.branchId} ${i}`}
          title={l.text}
          reason={named ? l.branchName : undefined}
          tone={tone}
          action={action(l)}
        />
      ))}
      {!all && looks.length > FIRST && <Button onClick={() => setAll(true)}>شوف الباقي</Button>}
    </div>
  );
}
