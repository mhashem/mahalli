import type { ReactNode } from 'react';
import { Button } from './Button.tsx';

export interface ToastProps {
  children: string;
  onUndo?: () => void;
}
/** Only the look. Screens call `useToast()` of `app/ToastHost`. */
export function Toast({ children, onUndo }: ToastProps) {
  return (
    <span className="mh-toast">
      <span>{children}</span>
      {onUndo && (
        <button type="button" onClick={onUndo}>
          تراجع
        </button>
      )}
    </span>
  );
}

interface Answer {
  /** Says what will happen: «اطلب 24», not «موافق» */
  label: string;
  onClick: () => void;
}
export interface AskCardProps {
  title: ReactNode;
  hint?: ReactNode;
  yes: Answer;
  no: Answer;
}
/** A question for the owner, answered with one tap. */
export function AskCard({ title, hint, yes, no }: AskCardProps) {
  return (
    <section className="mh-ask">
      <div>
        <p className="mh-ask__title">{title}</p>
        {hint && <p className="mh-ask__hint">{hint}</p>}
      </div>
      <div className="mh-ask__answers">
        <Button kind="action" onClick={yes.onClick}>
          {yes.label}
        </Button>
        <Button onClick={no.onClick}>{no.label}</Button>
      </div>
    </section>
  );
}

export interface AlertRowProps {
  title: string;
  reason: ReactNode;
  /** `debt` for a late subscription, `danger` for the rest */
  tone?: 'danger' | 'debt';
  action?: Answer;
}
export function AlertRow({ title, reason, tone = 'danger', action }: AlertRowProps) {
  return (
    <div className={`mh-alert mh-alert--${tone}`}>
      <div className="mh-alert__text">
        <p className="mh-alert__title">{title}</p>
        <p className="mh-alert__reason">{reason}</p>
      </div>
      {action && (
        <Button kind="ink" small onClick={action.onClick}>
          {action.label}
        </Button>
      )}
    </div>
  );
}
