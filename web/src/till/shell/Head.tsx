import { useState } from 'react';
import { useTill } from '../../app/useTill.ts';
import { Button, type ButtonKind } from '../../ui/index.ts';
import type { Enrolling } from '../enter/useEnroll.ts';
import { ConnectionDialog } from './ConnectionDialog.tsx';

/** The small sign: whether the internet is there, and how many sales wait for it. */
function sign({ connection, rejected }: Pick<ReturnType<typeof useTill>, 'connection' | 'rejected'>): {
  kind: ButtonKind;
  text: string;
} {
  const { status, pending } = connection;
  const waiting = pending > 0 ? ` (${pending} ناطر)` : '';
  if (status === 'refused') return { kind: 'danger', text: `الجهاز موقّف${waiting}` };
  if (rejected.length > 0) return { kind: 'danger', text: `${rejected.length} ما انقبلت` };
  if (status === 'offline') return { kind: 'sun', text: `بلا إنترنت${waiting}` };
  return { kind: 'ok', text: `في إنترنت${waiting}` };
}

export interface HeadProps {
  title: string;
  /** On a big screen the name of the shop stands over the shelf */
  selling: boolean;
  enrolling: Enrolling;
}
export function Head({ title, selling, enrolling }: HeadProps) {
  const till = useTill();
  const [open, setOpen] = useState(false);
  const { kind, text } = sign(till);
  const shop = till.branch?.name ?? till.state.shop;
  return (
    <header className="head">
      <h1 className="mh-title">
        {selling && shop ? (
          <>
            <span className="sell__wide">{shop}</span>
            <span className="sell__narrow">{title}</span>
          </>
        ) : (
          title
        )}
      </h1>
      <Button small kind={kind} onClick={() => setOpen(true)}>
        {text}
      </Button>
      <Button small title="قفّل الشاشة" onClick={till.signOut}>
        {till.user?.name}
      </Button>
      {open && <ConnectionDialog enrolling={enrolling} onClose={() => setOpen(false)} />}
    </header>
  );
}
