import { useEffect } from 'react';
import { Splash } from '../app/Splash.tsx';
import { isApp } from '../app/install.ts';
import { go, usePath } from '../app/router.tsx';
import { useTill } from '../app/useTill.ts';
import { Button } from '../ui/index.ts';
import { useBack } from '../ui/useBack.ts';
import { CUSTOMER_PATH } from './customer/channel.ts';
import { CustomerDisplay } from './customer/CustomerDisplay.tsx';
import { Enroll } from './enter/Enroll.tsx';
import { Install } from './enter/Install.tsx';
import { Login } from './enter/Login.tsx';
import { useEnroll } from './enter/useEnroll.ts';
import { loadScreens } from './screens.ts';
import { keepOnDevice } from './sell/kept.ts';
import { Shell } from './shell/Shell.tsx';
import './till.css';

/** From a new device to a person who sells: one step at a time, and each only until it is done. */
function Till() {
  const { ready, problem, device, user, start } = useTill();
  const enrolling = useEnroll();
  const branchId = device?.branchId;
  useEffect(() => {
    if (branchId) keepOnDevice(branchId); // while the PIN is typed
  }, [branchId]);
  // the navigation replaces the address, so from any screen Back goes to the selling one
  useBack(usePath() !== '/', () => go('/', { replace: true }));
  if (problem && !ready)
    return (
      <Splash>
        <h1>محلّي</h1>
        <p role="alert">{problem}</p>
        <Button kind="action" onClick={() => void start().catch(() => {})}>
          جرّب كمان مرة
        </Button>
      </Splash>
    );
  if (!ready) return <Splash />;
  if (!device) return <Enroll key={enrolling.code} enrolling={enrolling} />;
  if (enrolling.fresh && !isApp()) return <Install onDone={enrolling.welcomed} />;
  if (!user) return <Login />;
  return <Shell user={user} enrolling={enrolling} />;
}

export default function TillApp() {
  useEffect(loadScreens, []);
  return usePath() === CUSTOMER_PATH ? <CustomerDisplay /> : <Till />;
}
