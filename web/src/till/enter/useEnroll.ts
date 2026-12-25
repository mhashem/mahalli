import { useCallback, useEffect, useEffectEvent, useState } from 'react';
import { useToast } from '../../app/ToastHost.tsx';
import { useTill } from '../../app/useTill.ts';
import { deviceOf, takeCode } from './enroll.ts';

/** Before anything is drawn: the code must not stay in the address bar. */
let opened = takeCode();
const takeOpened = (): string | null => {
  const code = opened;
  opened = null;
  return code;
};

export interface Enrolling {
  busy: boolean;
  /** Why the last try failed, in words to show */
  problem: string | null;
  /** The code of the last try that failed, so nobody types it again when the internet is back */
  code: string;
  /** True from the moment this browser became a till until `welcome` is called */
  fresh: boolean;
  enroll: (text: string) => Promise<boolean>;
  welcomed: () => void;
}
/** Makes this browser a till: from a code that was typed or scanned, or from the address it was opened with. */
export function useEnroll(): Enrolling {
  const till = useTill();
  const say = useToast();
  const enrollTill = till.enroll;
  const was = till.device !== null;
  const [state, setState] = useState({ busy: false, problem: null as string | null, code: '', fresh: false });
  const enroll = useCallback(
    async (text: string) => {
      setState((s) => ({ ...s, busy: true, problem: null }));
      try {
        const device = await deviceOf(text);
        await enrollTill(device);
        setState({ busy: false, problem: null, code: '', fresh: !was });
        if (was) say(`انربط الجهاز: ${device.name}`);
        return true;
      } catch (e) {
        const problem = e instanceof Error ? e.message : String(e);
        setState((s) => ({ ...s, busy: false, problem, code: text }));
        if (was) say(problem);
        return false;
      }
    },
    [enrollTill, say, was],
  );
  const follow = useEffectEvent((code: string | null) => {
    if (code) void enroll(code);
  });
  useEffect(() => {
    const first = setTimeout(() => follow(takeOpened()));
    const changed = () => follow(takeCode());
    addEventListener('hashchange', changed);
    return () => {
      clearTimeout(first);
      removeEventListener('hashchange', changed);
    };
  }, []);
  const welcomed = useCallback(() => setState((s) => ({ ...s, fresh: false })), []);
  return { ...state, enroll, welcomed };
}
