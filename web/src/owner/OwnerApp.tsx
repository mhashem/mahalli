import { useEffect } from 'react';
import { Loaded } from '../app/Loaded.tsx';
import { go, usePlace } from '../app/router.tsx';
import { SessionGate, useSession, type WayIn } from '../app/session.tsx';
import { SignIn } from '../app/SignIn.tsx';
import { useFetch, type Fetched } from '../app/useFetch.ts';
import { Button, Nav, type NavItem } from '../ui/index.ts';
import { Account } from './Account.tsx';
import { Branches } from './Branches.tsx';
import { Home } from './Home.tsx';
import { People } from './People.tsx';
import { Person } from './Person.tsx';
import { Reports } from './Reports.tsx';
import { SignUp } from './SignUp.tsx';
import type { Branch, Me } from './types.ts';
import './owner.css';

export default function OwnerApp() {
  return (
    <SessionGate door="" signIn={Way}>
      <Places />
    </SessionGate>
  );
}

function Way(way: WayIn) {
  const { parts, query } = usePlace('/owner');
  if (parts[0] === 'signup') return <SignUp step={Number(query.get('step')) || 1} enter={way.enter} />;
  return (
    <SignIn title="محلّي" {...way}>
      <Button kind="white" onClick={() => go('/owner/signup')}>
        محل جديد؟ افتح حساب
      </Button>
    </SignIn>
  );
}

const PLACES = ['home', 'reports', 'branches', 'people', 'account'] as const;
type PlaceName = (typeof PLACES)[number];
const ITEMS: NavItem<PlaceName>[] = [
  { id: 'home', label: 'اليوم', icon: 'sell' },
  { id: 'reports', label: 'تقارير', icon: 'reports' },
  { id: 'branches', label: 'الفروع', icon: 'shop' },
  { id: 'people', label: 'الموظفين', icon: 'people' },
  { id: 'account', label: 'حسابي', icon: 'person' },
];

function Places() {
  const { me } = useSession<Me>();
  const { parts, query } = usePlace('/owner');
  const branches = useFetch<Branch[]>('/branches');
  const items = ITEMS.filter((i) => i.id !== 'people' || me.user.role === 'owner');
  const place = items.find((i) => i.id === parts[0])?.id ?? 'home';
  // an address that leads nowhere, such as the sign up of someone who is in
  const lost = parts.length > 0 && place === 'home';
  useEffect(() => {
    if (lost) go('/owner', { replace: true });
  }, [lost]);
  return (
    <div className="mh-app">
      <Nav items={items} current={place} onGo={(id) => go(id === 'home' ? '/owner' : `/owner/${id}`)} />
      {place === 'home' && <Home query={query} branches={branches} />}
      {place === 'reports' && <Reports query={query} branches={branches} />}
      {place === 'branches' && <Branches parts={parts.slice(1)} branches={branches} />}
      {place === 'people' && <Staff id={parts[1]} branches={branches} />}
      {place === 'account' && <Account />}
    </div>
  );
}

function Staff({ id, branches }: { id: string | undefined; branches: Fetched<Branch[]> }) {
  if (!id) return <People branches={branches} />;
  return <Loaded from={branches}>{(all) => <Person key={id} id={id} branches={all} />}</Loaded>;
}
