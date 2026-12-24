import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { Toast } from '../ui/index.ts';

/** `say('تسجّلت الدفعة', undo)`: what happened, and how to take it back. A new one takes the place of the last. */
export type Say = (text: string, undo?: () => void) => void;

const STAYS = 4000;
const Context = createContext<Say>(() => {});
export const useToast = (): Say => useContext(Context);

interface Message {
  id: number;
  text: string;
  undo?: () => void;
}
export function ToastHost({ children }: { children: ReactNode }) {
  const [message, setMessage] = useState<Message | null>(null);
  const [held, setHeld] = useState(false);
  const say = useCallback<Say>((text, undo) => {
    setHeld(false);
    setMessage((last) => ({ id: (last?.id ?? 0) + 1, text, undo }));
  }, []);
  useEffect(() => {
    if (!message || held) return;
    const timer = setTimeout(() => setMessage(null), STAYS);
    return () => clearTimeout(timer);
  }, [message, held]);
  const undo = message?.undo;
  const takeBack = () => {
    setHeld(false);
    setMessage(null);
    undo?.();
  };
  const hold = () => setHeld(true);
  const release = () => setHeld(false);
  return (
    <Context value={say}>
      {children}
      {/* always on the page: a screen reader only reads changes inside a region it already knows */}
      <output className="mh-toasts">
        {message && (
          <span
            key={message.id}
            onPointerEnter={hold}
            onPointerLeave={release}
            onFocus={hold}
            onBlur={release}
          >
            <Toast onUndo={undo && takeBack}>{message.text}</Toast>
          </span>
        )}
      </output>
    </Context>
  );
}
