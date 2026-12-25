import { invoiceLabel } from '../../domain/invoice.ts';
import { useState } from 'react';
import { useTill } from '../../app/useTill.ts';
import type { ShopEvent } from '../../domain/events.ts';
import { usd } from '../../domain/money.ts';
import { Button, Dialog, Facts, ListRow } from '../../ui/index.ts';
import { EnrollForm } from '../enter/EnrollForm.tsx';
import type { Enrolling } from '../enter/useEnroll.ts';
import { clock, day } from '../receipt/text.ts';

const SAYS = {
  connecting: 'عم نوصل…',
  online: 'كل شي عم يوصل.',
  offline: 'البيع ماشي بلا إنترنت. كل شي محفوظ هون، وبيوصل لحاله لما يرجع.',
  refused: 'صاحب المحل وقّف هالجهاز. البيع ماشي ومحفوظ هون، بس ما عم يوصل. حط رمز جديد ليرجع يوصل.',
} as const;

const named = (e: ShopEvent): string =>
  e.type === 'sold' ? `فاتورة ${invoiceLabel(e.no)}: ${usd(e.total)}` : 'عملية';

function Rejected() {
  const { rejected } = useTill();
  if (rejected.length === 0) return null;
  return (
    <div>
      <p>هودي ما انقبلوا، ومش محسوبين. خبّر الدعم:</p>
      {rejected.map(({ event }) => (
        <ListRow key={event.id} title={named(event)} meta={`${day(event.at)} ${clock(event.at)}`} />
      ))}
    </div>
  );
}

/** Everything about the connection in one place, opened from the small sign. */
export function ConnectionDialog({ enrolling, onClose }: { enrolling: Enrolling; onClose: () => void }) {
  const { connection, syncNow } = useTill();
  const [trying, setTrying] = useState(false);
  const { status, pending, lastSyncAt } = connection;
  const again = async () => {
    setTrying(true);
    await syncNow();
    setTrying(false);
  };
  return (
    <Dialog title="الإنترنت" onClose={onClose}>
      <output>{SAYS[status]}</output>
      <Facts
        rows={[
          { label: 'ناطر يوصل', value: pending },
          {
            label: 'آخر مرة وصل',
            value: lastSyncAt === null ? 'ولا مرة' : <bdi>{`${day(lastSyncAt)} ${clock(lastSyncAt)}`}</bdi>,
          },
        ]}
      />
      <Rejected />
      {status === 'refused' ? (
        <EnrollForm enrolling={enrolling} onDone={onClose} />
      ) : (
        <Button kind="action" wide disabled={trying} onClick={() => void again()}>
          {trying ? 'عم نجرّب…' : 'جرّب هلّق'}
        </Button>
      )}
    </Dialog>
  );
}
