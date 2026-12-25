import { useState } from 'react';
import { Loaded, Problem } from '../app/Loaded.tsx';
import { go } from '../app/router.tsx';
import { useSession } from '../app/session.tsx';
import { useToast } from '../app/ToastHost.tsx';
import { useFetch } from '../app/useFetch.ts';
import { useSending } from '../app/useSending.ts';
import { Button, Card, Empty, Facts, Icon, ListRow, Sheet } from '../ui/index.ts';
import { deviceLine, seen } from './text.ts';
import type { Branch, Device } from './types.ts';

export function Devices({ branch, onChange }: { branch: Branch; onChange: () => void }) {
  const devices = useFetch<Device[]>(`/branches/${branch.id}/devices`);
  const [open, setOpen] = useState<Device | null>(null);
  return (
    <Card title="الكاسات">
      <Loaded from={devices}>
        {(all) => {
          const inUse = all.filter((d) => !d.revoked);
          return (
            <div className="own-rows">
              {inUse.map((d) => (
                <ListRow
                  key={d.id}
                  title={d.name}
                  meta={deviceLine(d)}
                  value={<Icon name="forward" />}
                  onPick={() => setOpen(d)}
                />
              ))}
              {inUse.length === 0 && (
                <Empty icon="drawer" title="ما في كاسة بعد" hint="الكاسة هي الجهاز يلي بتبيع عليه." />
              )}
            </div>
          );
        }}
      </Loaded>
      {branch.active && (
        <Button kind="action" onClick={() => go(`/owner/branches/${branch.id}/till`)}>
          زيد كاسة
        </Button>
      )}
      {open && (
        <Till
          device={open}
          onClose={() => setOpen(null)}
          onStop={() => {
            devices.reload();
            onChange();
          }}
        />
      )}
    </Card>
  );
}

interface TillProps {
  device: Device;
  onClose: () => void;
  onStop: () => void;
}
/** Stopping cannot be taken back, so it is not next to the name in the list, and says what it does. */
function Till({ device, onClose, onStop }: TillProps) {
  const { send } = useSession();
  const say = useToast();
  const stopping = useSending(async () => {
    await send('DELETE', `/devices/${device.id}`);
    say(`وقفت «${device.name}»`);
    onClose();
    onStop();
  });
  return (
    <Sheet title={device.name} onClose={onClose}>
      <Facts
        rows={[
          { label: 'الاتصال', value: seen(device.lastSeenAt) },
          { label: 'بيعات ناطرة توصل', value: device.pending },
        ]}
      />
      {device.pending > 0 && (
        <p className="mh-danger">في بيعات بعدها ما وصلت لهون. شبّك الكاسة عالإنترنت قبل ما توقّفها.</p>
      )}
      <p>ضاعت أو بدّلتها؟ وقّفها، وما بقى يوصل شي منها ولا إلها. إذا بدك ياها بعدين، اربطها من جديد.</p>
      <Problem text={stopping.error?.message} />
      <Button kind="danger" disabled={stopping.busy} onClick={() => stopping.run()}>
        وقّف هالكاسة
      </Button>
    </Sheet>
  );
}
