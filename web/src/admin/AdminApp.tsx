import { go, usePlace } from '../app/router.tsx';
import { SessionGate, type WayIn } from '../app/session.tsx';
import { SignIn } from '../app/SignIn.tsx';
import { useFetch } from '../app/useFetch.ts';
import { Nav, type NavItem } from '../ui/index.ts';
import { Accounts } from './Accounts.tsx';
import { Audit } from './Audit.tsx';
import { Home } from './Home.tsx';
import { Plans } from './Plans.tsx';
import type { Overview } from './types.ts';
import './admin.css';

const AdminSignIn = (way: WayIn) => <SignIn title="الإدارة" {...way} />;

export default function AdminApp() {
  return (
    <SessionGate door="/admin" signIn={AdminSignIn}>
      <Places />
    </SessionGate>
  );
}

type PlaceName = 'home' | 'accounts' | 'plans' | 'audit';
const placeOf = (name = 'home'): PlaceName =>
  name === 'accounts' || name === 'plans' || name === 'audit' ? name : 'home';

function Places() {
  const { parts, query } = usePlace('/admin');
  const overview = useFetch<Overview>('/admin/overview');
  const place = placeOf(parts[0]);
  const items: NavItem<PlaceName>[] = [
    { id: 'home', label: 'نظرة عامة', icon: 'reports', count: overview.data?.attention },
    { id: 'accounts', label: 'المحلات', icon: 'shop' },
    { id: 'plans', label: 'الاشتراكات', icon: 'invoices', count: overview.data?.late },
    { id: 'audit', label: 'السجل', icon: 'file' },
  ];
  const open = (id: string) => {
    if (id === 'home' || id === 'plans') overview.reload(); // its numbers may be from this morning
    go(id === 'home' ? '/admin' : `/admin/${id}`);
  };
  return (
    <div className="mh-app">
      <Nav title="الإدارة" items={items} current={place} onGo={open} />
      {place === 'home' && <Home overview={overview} />}
      {place === 'accounts' && <Accounts id={parts[1]} query={query} onChange={overview.reload} />}
      {place === 'plans' && <Plans overview={overview} />}
      {place === 'audit' && <Audit account={query.get('account')} />}
    </div>
  );
}
