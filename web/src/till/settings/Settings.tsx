import { useState } from 'react';
import { canFillScreen, fillScreen, isApp, useInstall } from '../../app/install.ts';
import { useTill } from '../../app/useTill.ts';
import type { Role } from '../../domain/events.ts';
import { Button, Card, Chips, Facts } from '../../ui/index.ts';
import { clock, day } from '../receipt/text.ts';
import { lockMinutes, setLockMinutes } from '../settings.ts';
import { Options } from './Options.tsx';
import { Rate } from './Rate.tsx';
import './settings.css';

function OnScreen() {
  const { install, how } = useInstall();
  return (
    <Card title="تطبيق على الشاشة" tone="ink">
      <p>بيفتح على كل الشاشة، بلا متصفّح وبلا عنوان فوق.</p>
      {isApp() && <p className="settings__end">نازل على هالجهاز.</p>}
      {!isApp() && !install && <p>{how}</p>}
      {install && !isApp() && (
        <Button kind="sun" className="settings__end" wide onClick={() => void install()}>
          نزّله على هالجهاز
        </Button>
      )}
      {!install && canFillScreen() && (
        <Button kind="sun" className="settings__end" wide onClick={fillScreen}>
          افتحه على كل الشاشة
        </Button>
      )}
    </Card>
  );
}

const MINUTES = [1, 5, 15, 30].map((id) => ({
  id,
  label: id === 1 ? 'دقيقة' : id < 11 ? `${id} دقايق` : `${id} دقيقة`,
}));
/** Only on this device: the one by the door locks sooner than the one in the office. */
function Lock() {
  const [minutes, setMinutes] = useState(lockMinutes);
  return (
    <Card title="قفل هالجهاز">
      <p>بيقفل لحاله إذا ما حدا كبس عليه.</p>
      <Chips
        label="بعد قديش بيقفل"
        look="fill"
        options={MINUTES}
        value={minutes}
        onChange={(n) => {
          setLockMinutes(n);
          setMinutes(n);
        }}
      />
    </Card>
  );
}

const DOES: Record<Role, string> = {
  owner: 'كل شي',
  manager: 'كل شي بهالمحل',
  cashier: 'بيع، فواتير، دفتر، صندوق',
};
function People() {
  const { people, connection, device } = useTill();
  const { lastSyncAt, status } = connection;
  const last = lastSyncAt === null ? 'ولا مرة' : `\u2066${day(lastSyncAt)} ${clock(lastSyncAt)}\u2069`;
  return (
    <Card title="الموظفين">
      <Facts rows={people.map((p) => ({ id: p.id, label: p.name, value: DOES[p.role] }))} />
      <p className="mh-meta">بتزيد موظف أو بتغيّر رقمه السري من صفحة صاحب المحل.</p>
      <h2 className="mh-section">الأجهزة والنسخ</h2>
      <Facts
        rows={[
          { label: 'هالجهاز', value: device?.name ?? '' },
          { label: 'النسخة الاحتياطية', value: status === 'online' ? last : `ناطرة الإنترنت، آخرها ${last}` },
        ]}
      />
    </Card>
  );
}

export default function Settings() {
  const { rate } = useTill().state;
  return (
    <div className="cards">
      <Rate key={rate} rate={rate} />
      <OnScreen />
      <Options />
      <Lock />
      <People />
    </div>
  );
}
