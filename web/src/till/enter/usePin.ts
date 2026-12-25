import { useEffect, useState } from 'react';
import { useTill } from '../../app/useTill.ts';
import { useIsScan } from '../scan/useScanner.ts';
import { setLastUser } from '../settings.ts';
import { rightPin, waitLeft, wrongPin } from './pin-guard.ts';

const WRONG = 'الرقم غلط، جرّب مرة تانية';
const NOT_A_PIN = 'هيدا barcode. اكتب رقمك السرّي.';

export interface PinState {
  try: (userId: string, pin: string) => void;
  /** While the PIN is worked out, and during the wait after wrong ones */
  disabled: boolean;
  message?: string;
}
/** Checks a PIN and makes who guesses wait. */
export function usePin(): PinState {
  const { signIn } = useTill();
  const [checking, setChecking] = useState(false);
  const isScan = useIsScan();
  const [problem, setProblem] = useState<string>();
  const [left, setLeft] = useState(waitLeft);
  const waiting = left > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = setInterval(() => setLeft(waitLeft()), 250);
    return () => clearInterval(timer);
  }, [waiting]);

  const attempt = async (userId: string, pin: string) => {
    const wait = waitLeft(); // another tab may have used up the tries
    if (wait > 0) return setLeft(wait);
    setChecking(true);
    try {
      if (await isScan()) return setProblem(NOT_A_PIN);
      if (await signIn(userId, pin)) {
        rightPin();
        setLastUser(userId);
        return;
      }
      wrongPin();
      setProblem(WRONG);
      setLeft(waitLeft());
    } finally {
      setChecking(false);
    }
  };
  const wait = `5 مرات غلط. استنّى ${Math.ceil(left / 1000)} ثانية.`;
  return {
    try: (userId, pin) => void attempt(userId, pin),
    disabled: checking || waiting,
    message: waiting ? wait : problem,
  };
}
