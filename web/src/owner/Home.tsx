import { Loaded } from '../app/Loaded.tsx';
import { go } from '../app/router.tsx';
import { useSession } from '../app/session.tsx';
import { useFetch, type Fetched } from '../app/useFetch.ts';
import { usd } from '../domain/money.ts';
import { Button, Card, Chips, ListRow, Money } from '../ui/index.ts';
import { NeedsLook } from './NeedsLook.tsx';
import { daysOf, invoices, RANGES, soonOver, subscription, zoneOf, type Range } from './text.ts';
import type { Branch, Me, Summary } from './types.ts';

const SOLD: Partial<Record<Range, string>> = {
  today: 'بعنا اليوم',
  yesterday: 'بعنا مبارح',
  week: 'بعنا بآخر 7 أيام',
};
const CHOICES = RANGES.filter((r) => SOLD[r.id]);

const pick = (id: Range) => go(id === 'today' ? '/owner' : `/owner?range=${id}`, { replace: true });

export function Home({ query, branches }: { query: URLSearchParams; branches: Fetched<Branch[]> }) {
  const { me } = useSession<Me>();
  const range = CHOICES.find((r) => r.id === query.get('range'))?.id ?? 'today';
  const { from, to } = daysOf(new URLSearchParams({ range }), zoneOf(me));
  const summary = useFetch<Summary>(`/reports/summary?from=${from}&to=${to}`);
  const many = me.branches.length > 1 || (branches.data?.length ?? 0) > 1;
  return (
    <main className="own-home">
      <div className="own-today">
        <p>{me.account.name}</p>
        <h1>{SOLD[range]}</h1>
        <Loaded from={summary}>
          {(s) => (
            <>
              <p className="mh-amount-hero">
                <Money>{usd(s.sales)}</Money>
              </p>
              <p>
                {invoices(s.count)}، والربح <Money>{usd(s.profit)}</Money>
              </p>
            </>
          )}
        </Loaded>
        <Chips label="أي أيام" look="ink" options={CHOICES} value={range} onChange={pick} />
      </div>
      <div className="own-home__rest">
        <FirstTill branches={branches.data} />
        <Late me={me} />
        <NeedsLook named={many} />
        {many && summary.data && <Each summary={summary.data} />}
      </div>
    </main>
  );
}

/** Someone who left before the first till finds the way again here. */
function FirstTill({ branches }: { branches: Branch[] | null }) {
  const first = branches?.find((b) => b.active);
  // a till whose code was made and never used sells nothing yet
  if (!first || branches?.some((b) => b.devices > 0 && b.lastSeenAt !== null)) return null;
  return (
    <Card tone="sun" title="باقي خطوة: اربط الكاسة">
      <p>الكاسة هي الجهاز يلي بتبيع عليه. بدها دقيقة.</p>
      <Button kind="main" onClick={() => go(`/owner/branches/${first.id}/till`)}>
        اربط الكاسة
      </Button>
    </Card>
  );
}

function Late({ me: { user, subscription: sub } }: { me: Me }) {
  if (user.role !== 'owner' || !soonOver(sub)) return null;
  const { title, text } = subscription(sub);
  return (
    <Card tone="sun" title={sub.status === 'late' ? title : `الاشتراك: ${title}`}>
      <p>{text}</p>
    </Card>
  );
}

const Each = ({ summary }: { summary: Summary }) => (
  <Card title="كل فرع شو باع">
    <div className="own-rows">
      {summary.branches
        .toSorted((a, b) => b.sales - a.sales)
        .map((b) => (
          <ListRow
            key={b.id}
            title={b.name}
            meta={invoices(b.count)}
            value={<Money>{usd(b.sales)}</Money>}
            onPick={() => go(`/owner/branches/${b.id}`)}
          />
        ))}
    </div>
  </Card>
);
