import { useState } from 'react';
import type { ApiError } from '../data/errors.ts';
import { Loaded, More } from '../app/Loaded.tsx';
import { go } from '../app/router.tsx';
import { useSession } from '../app/session.tsx';
import { useToast } from '../app/ToastHost.tsx';
import { useFetch, usePages, type Fetched } from '../app/useFetch.ts';
import { usd } from '../domain/money.ts';
import { counted, WORDS } from '../domain/words.ts';
import { AlertRow, Button, Card, KpiStrip } from '../ui/index.ts';
import { OfferCard } from './Offer.tsx';
import { Page } from './Page.tsx';
import { PaySheet } from './PaySheet.tsx';
import { why } from './text.ts';
import type { Account, Me, Offer, Overview } from './types.ts';

const greeting = () => (new Date().getHours() < 12 ? 'صباح الخير' : 'مسا الخير');

export function Home({ overview }: { overview: Fetched<Overview> }) {
  const { me, signOut } = useSession<Me>();
  const say = useToast();
  const offer = useFetch<Offer>('/admin/offer');
  return (
    <Page
      title={`${greeting()}، ${me.name}`}
      side={<Button onClick={() => void signOut().catch((e: ApiError) => say(e.message))}>اطلع</Button>}
    >
      <Loaded from={overview}>{(o) => <KpiStrip light items={numbers(o)} />}</Loaded>
      <div className="adm-two">
        <NeedUs onChange={overview.reload} />
        <Loaded from={offer}>{(o) => <OfferCard offer={o} />}</Loaded>
      </div>
    </Page>
  );
}

const numbers = (o: Overview) => [
  {
    label: 'محلات عنا',
    value: String(o.accounts),
    note: `${counted(o.branches, WORDS.branch)}، و${o.trials} تجربة`,
  },
  {
    label: 'أجهزة شغّالة هلّق',
    value: String(o.devicesOnline),
    note: `من ${o.devices}. آخر اتصال أقل من ساعة`,
  },
  { label: 'بدهن انتباه', value: String(o.attention), note: 'اتصال أو اشتراك' },
  { label: 'المتوقّع بالشهر', value: usd(o.monthlyCents), note: 'مع التجربة والمتأخرين' },
];

function NeedUs({ onChange }: { onChange: () => void }) {
  const list = usePages<Account>('/admin/accounts?filter=attention&limit=20');
  const [paying, setPaying] = useState<Account | null>(null);
  const refresh = () => {
    list.reload();
    onChange();
  };
  const action = (a: Account) =>
    a.attention.every((reason) => reason === 'late')
      ? { label: 'سجّل دفعة', onClick: () => setPaying(a) }
      : { label: 'شوف المحل', onClick: () => go(`/admin/accounts/${a.id}`) };
  return (
    <Card title={list.data?.length === 0 ? 'كلو تمام اليوم' : 'هول بدهن ياك اليوم'}>
      <Loaded from={list}>
        {(accounts) => (
          <div className="adm-stack">
            {accounts.length === 0 && <p className="mh-meta">كل الأجهزة عم تتصل، وما في اشتراك متأخر.</p>}
            {accounts.map((a) => (
              <AlertRow
                key={a.id}
                title={a.name}
                reason={why(a)}
                tone={a.attention.every((reason) => reason === 'late') ? 'debt' : 'danger'}
                action={action(a)}
              />
            ))}
          </div>
        )}
      </Loaded>
      <More of={list} />
      {paying && <PaySheet account={paying} onClose={() => setPaying(null)} onChange={refresh} />}
    </Card>
  );
}
