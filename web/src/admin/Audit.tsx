import { Loaded, More } from '../app/Loaded.tsx';
import { go } from '../app/router.tsx';
import { useFetch, usePages } from '../app/useFetch.ts';
import { date, time } from '../domain/words.ts';
import { Button, Card, Empty, ListRow } from '../ui/index.ts';
import { Page } from './Page.tsx';
import { auditBy, auditDetails, auditTitle } from './text.ts';
import type { AuditRow, Plan } from './types.ts';

/** Who changed what, for everyone or for one account. */
export function Audit({ account }: { account: string | null }) {
  const list = usePages<AuditRow>(`/admin/audit${account ? `?account=${account}` : ''}`);
  const plans = useFetch<Plan[]>('/admin/plans'); // only for their names: the rows do not wait for it
  const name = account && list.data?.[0]?.account?.name;
  const open = (row: AuditRow) =>
    row.account && !account ? () => go(`/admin/accounts/${row.account?.id}`) : undefined;
  return (
    <Page title="السجل" side={account && <Button onClick={() => go('/admin/audit')}>كل السجل</Button>}>
      {name && <p className="mh-section">{name}</p>}
      <Loaded from={list}>
        {(rows) =>
          rows.length === 0 ? (
            <Card>
              <Empty title="ما في شي بعد" />
            </Card>
          ) : (
            <Card flush>
              {rows.map((row) => (
                <ListRow
                  key={row.id}
                  title={[auditTitle(row), !account && row.account?.name].filter(Boolean).join('، ')}
                  meta={<Meta row={row} plans={plans.data ?? []} />}
                  onPick={open(row)}
                />
              ))}
            </Card>
          )
        }
      </Loaded>
      <More of={list} />
    </Page>
  );
}

function Meta({ row, plans }: { row: AuditRow; plans: readonly Plan[] }) {
  const details = auditDetails(row, plans);
  return (
    <>
      {details && <span className="adm-details">{details}</span>}
      {auditBy(row)} · {date(row.at)} · {time(row.at)}
    </>
  );
}
