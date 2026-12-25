import { useState } from 'react';
import { Loaded, More } from '../app/Loaded.tsx';
import { useFetch, usePages, type Fetched } from '../app/useFetch.ts';
import { usd } from '../domain/money.ts';
import { Button, Card, KpiStrip, ListRow, Money } from '../ui/index.ts';
import { OfferCard, OfferSheet } from './Offer.tsx';
import { Page } from './Page.tsx';
import { PaySheet } from './PaySheet.tsx';
import { PlanSheet } from './PlanSheet.tsx';
import { monthly, standing } from './text.ts';
import type { Account, Offer, Overview, Plan } from './types.ts';

const numbers = (o: Overview) => [
  { label: 'عم يدفعوا', value: String(o.accounts - o.trials - o.late) },
  { label: 'تجربة', value: String(o.trials) },
  { label: 'متأخرين', value: String(o.late) },
  { label: 'المتوقّع بالشهر', value: usd(o.monthlyCents) },
];

/** Who has to pay, what we ask for, and the launch offer. */
export function Plans({ overview }: { overview: Fetched<Overview> }) {
  return (
    <Page title="الاشتراكات">
      <Loaded from={overview}>{(o) => <KpiStrip light items={numbers(o)} />}</Loaded>
      <div className="adm-two">
        <Late onChange={overview.reload} />
        <div className="adm-stack adm-stack--cards">
          <PlanList onChange={overview.reload} />
          <LaunchOffer />
        </div>
      </div>
    </Page>
  );
}

function Late({ onChange }: { onChange: () => void }) {
  const list = usePages<Account>('/admin/accounts?filter=late&limit=20');
  const [paying, setPaying] = useState<Account | null>(null);
  const refresh = () => {
    list.reload();
    onChange();
  };
  return (
    <Card title="مين دوره يدفع">
      <Loaded from={list}>
        {(accounts) => (
          <div>
            {accounts.length === 0 && <p className="mh-meta">ما حدا متأخر.</p>}
            {accounts.map((a) => (
              <div key={a.id} className="adm-due">
                <div className="adm-due__text">
                  {a.name}
                  <p className="mh-danger">{standing(a.subscription)}</p>
                </div>
                <b>
                  <Money>{monthly(a.subscription)}</Money>
                </b>
                <Button kind="ok" small aria-label={`سجّل دفعة من ${a.name}`} onClick={() => setPaying(a)}>
                  سجّل دفعة
                </Button>
              </div>
            ))}
          </div>
        )}
      </Loaded>
      <More of={list} />
      {paying && <PaySheet account={paying} onClose={() => setPaying(null)} onChange={refresh} />}
    </Card>
  );
}

const price = (p: Plan) =>
  `ثابت ${usd(p.baseCents)}، فرع ${usd(p.perBranchCents)}، شخص ${usd(p.perUserCents)}`;
function PlanList({ onChange }: { onChange: () => void }) {
  const plans = useFetch<Plan[]>('/admin/plans');
  const [open, setOpen] = useState<Plan | 'new' | null>(null);
  const refresh = () => {
    plans.reload();
    onChange();
  };
  return (
    <Card
      title="الخطط"
      side={
        <Button small onClick={() => setOpen('new')}>
          خطة جديدة
        </Button>
      }
    >
      <Loaded from={plans}>
        {(list) => (
          <div className="adm-rows">
            {list.length === 0 && (
              <p className="mh-meta">ما في خطط بعد. بلا خطة ما منعرف قديش كل محل بيدفع.</p>
            )}
            {list.map((p) => (
              <ListRow
                key={p.id}
                title={p.name}
                meta={p.active ? price(p) : `${price(p)}. ما عادت تنعطى`}
                value={<span className="adm-link">غيّر</span>}
                onPick={() => setOpen(p)}
              />
            ))}
          </div>
        )}
      </Loaded>
      {open && (
        <PlanSheet plan={open === 'new' ? null : open} onClose={() => setOpen(null)} onChange={refresh} />
      )}
    </Card>
  );
}

function LaunchOffer() {
  const offer = useFetch<Offer>('/admin/offer');
  const [open, setOpen] = useState(false);
  return (
    <Loaded from={offer}>
      {(o) => (
        <>
          <OfferCard offer={o} onEdit={() => setOpen(true)} />
          {open && <OfferSheet offer={o} onClose={() => setOpen(false)} onChange={offer.put} />}
        </>
      )}
    </Loaded>
  );
}
