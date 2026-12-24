import { useLayoutEffect, useRef, type RefObject } from 'react';
import { Loaded, More } from '../app/Loaded.tsx';
import { go } from '../app/router.tsx';
import { usePages } from '../app/useFetch.ts';
import { useSettled } from '../app/useSettled.ts';
import { useWide } from '../app/useWide.ts';
import { counted, WORDS } from '../domain/words.ts';
import { Card, Chips, ListRow, Money, SearchField, Table, type Column } from '../ui/index.ts';
import { AccountCard } from './AccountCard.tsx';
import { Page } from './Page.tsx';
import { monthly, phone, seen, standing } from './text.ts';
import type { Account } from './types.ts';

const FILTERS = [
  { id: '', label: 'الكل' },
  { id: 'attention', label: 'بدهن انتباه' },
  { id: 'trial', label: 'تجربة' },
  { id: 'late', label: 'متأخرين' },
];
const address = (id: string | undefined, query: URLSearchParams) =>
  `/admin/accounts${id ? `/${id}` : ''}${query.size ? `?${query}` : ''}`;

interface AccountsProps {
  /** The chosen one */
  id: string | undefined;
  query: URLSearchParams;
  onChange: () => void;
}
export function Accounts({ id, query, onChange }: AccountsProps) {
  const typed = query.get('q') ?? '';
  const filter = query.get('filter') ?? '';
  const q = useSettled(typed);
  const list = usePages<Account>(
    `/admin/accounts?${new URLSearchParams({ ...(q && { q }), ...(filter && { filter }) })}`,
  );
  const { box, remember } = usePlaceInList(id);
  const set = (name: string, value: string) => {
    const next = new URLSearchParams(query);
    if (value) next.set(name, value);
    else next.delete(name);
    go(address(id, next), { replace: true });
  };
  const pick = (a: Account) => {
    remember();
    go(address(a.id, query));
  };
  return (
    <Page title="المحلات">
      <div className="adm-filters">
        <SearchField label="فتّش عن اسم أو رقم تلفون" value={typed} onChange={(v) => set('q', v)} />
        <Chips label="أي محلات" options={FILTERS} value={filter} onChange={(v) => set('filter', v)} />
      </div>
      <div className="adm-split">
        <div ref={box} className="adm-split__list">
          <Loaded from={list}>
            {(accounts) => (
              <div className={list.busy ? 'adm-old' : undefined} aria-busy={list.busy}>
                <List accounts={accounts} selected={id} onPick={pick} />
              </div>
            )}
          </Loaded>
          <More of={list} />
        </div>
        {id && (
          <AccountCard
            key={id}
            id={id}
            onBack={() => go(address(undefined, query))}
            onChange={() => {
              list.reload();
              onChange();
            }}
          />
        )}
      </div>
    </Page>
  );
}

const pageOf = (box: RefObject<HTMLElement | null>) => box.current?.closest('main');
/** Where the card takes the place of the list, it starts at its top, and the list comes back where it was. */
function usePlaceInList(id: string | undefined) {
  const box = useRef<HTMLDivElement>(null);
  const was = useRef(0);
  const remember = () => (was.current = pageOf(box)?.scrollTop ?? 0);
  useLayoutEffect(() => {
    const main = pageOf(box);
    if (!main) return;
    if (!id) main.scrollTop = was.current;
    else if (box.current?.offsetParent) was.current = main.scrollTop;
    else main.scrollTop = 0;
  }, [id]);
  return { box, remember };
}

const late = (a: Account) => (a.subscription.status === 'late' ? 'mh-danger' : undefined);
const quiet = (a: Account) => (a.attention.includes('offline') ? 'mh-danger' : undefined);
const state = (a: Account) => (a.active ? standing(a.subscription) : 'موقّف');
const size = (a: Account) => `${counted(a.branches, WORDS.branch)}، ${counted(a.users, WORDS.person)}`;

const COLUMNS: Column<Account>[] = [
  {
    id: 'name',
    label: 'المحل',
    width: '30%',
    cell: (a) => (
      <>
        <span>{a.name}</span>
        <bdi className="mh-meta adm-under">{phone(a.phone)}</bdi>
      </>
    ),
  },
  { id: 'size', label: 'الفروع والأشخاص', cell: size },
  { id: 'seen', label: 'آخر اتصال', cell: (a) => <span className={quiet(a)}>{seen(a.lastSeenAt)}</span> },
  { id: 'standing', label: 'الاشتراك', cell: (a) => <span className={late(a)}>{state(a)}</span> },
  { id: 'monthly', label: 'بالشهر', cell: (a) => <Money>{monthly(a.subscription)}</Money> },
];

interface ListProps {
  accounts: Account[];
  selected: string | undefined;
  onPick: (a: Account) => void;
}
function List({ accounts, selected, onPick }: ListProps) {
  const wide = useWide();
  const none = 'ما في محل هيك';
  if (wide || accounts.length === 0)
    return (
      <Table
        caption="المحلات"
        columns={COLUMNS}
        rows={accounts}
        rowKey={(a) => a.id}
        onPick={onPick}
        selected={selected}
        empty={none}
        minWidth={600}
      />
    );
  return (
    <Card flush>
      {accounts.map((a) => (
        <ListRow
          key={a.id}
          title={a.name}
          meta={
            <>
              {size(a)}
              <br />
              <span className={quiet(a)}>آخر اتصال: {seen(a.lastSeenAt)}</span>
              <br />
              <span className={late(a)}>{state(a)}</span>
            </>
          }
          value={<Money>{monthly(a.subscription)}</Money>}
          onPick={() => onPick(a)}
        />
      ))}
    </Card>
  );
}
