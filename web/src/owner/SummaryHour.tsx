import { useEffect } from 'react';
import { Loaded, Problem } from '../app/Loaded.tsx';
import { useSession } from '../app/session.tsx';
import { useToast } from '../app/ToastHost.tsx';
import { useFetch, type Fetched } from '../app/useFetch.ts';
import { useSending } from '../app/useSending.ts';
import { Card, Select } from '../ui/index.ts';
import { hourName } from './text.ts';
import type { SummaryHour as Choice } from './types.ts';

const HOURS = [
  { id: '', label: 'ما بدي ياه' },
  ...Array.from({ length: 24 }, (_, hour) => ({ id: String(hour), label: hourName(hour) })),
];

/** When the numbers of the day come to them on WhatsApp. Not there at all on a server without WhatsApp. */
export function SummaryHour() {
  const choice = useFetch<Choice>('/me/summary');
  if (!choice.data && (!choice.error || choice.error.status === 404)) return null;
  return (
    <Card title="ملخص اليوم على واتساب">
      <Loaded from={choice}>{(now) => <Hour now={now} choice={choice} />}</Loaded>
    </Card>
  );
}

function Hour({ now, choice }: { now: Choice; choice: Fetched<Choice> }) {
  const { send } = useSession();
  const say = useToast();
  const saving = useSending(async (hour: number | null, undo?: () => void) => {
    choice.put(await send<Choice>('PATCH', '/me/summary', { hour }));
    say(hour === null ? 'ما منبعتلك شي بعد هلّق' : `منبعتلك كل يوم ${hourName(hour)}`, undo);
  });
  const pick = (id: string) => saving.run(id === '' ? null : Number(id), () => saving.run(now.hour));
  return (
    <>
      <Select
        label="أي ساعة نبعتلك ياه؟"
        options={HOURS}
        value={now.hour === null ? '' : String(now.hour)}
        onChange={pick}
      />
      <Problem text={saving.error?.message} />
      {now.hour === null && <p>كل يوم رسالة فيها قدّيش بعت وكم فاتورة، بلا ما تفوت لهون.</p>}
      {now.waitingForMessage && <WriteFirst phone={now.ourPhone} look={choice.reload} />}
      {now.hour !== null && !now.waitingForMessage && <p>كل شي جاهز. {tells(now.hour)}</p>}
    </>
  );
}
/** The server tells of the day before in the morning, and of the day so far from noon on. */
const tells = (hour: number) =>
  hour < 12 ? 'بتوصلك رسالة عن مبارح.' : 'بتوصلك رسالة عن اليوم لحد هيديك الساعة.';

const LOOKS_AGAIN = 4000;
const HELLO = 'مرحبا';
/** We write to nobody who did not write to us. The page notices by itself when they did. */
function WriteFirst({ phone, look }: { phone: string; look: () => void }) {
  useEffect(() => {
    const timer = setInterval(look, LOOKS_AGAIN);
    return () => clearInterval(timer);
  }, [look]);
  return (
    <>
      <p>
        <b>باقي خطوة:</b> ابعتلنا «{HELLO}» على واتساب، من نفس الرقم يلي بتفوت فيه لهون. قبلها ما فينا نكتبلك.
      </p>
      <a
        className="mh-btn mh-btn--action"
        href={`https://wa.me/${phone.replace('+', '')}?text=${encodeURIComponent(HELLO)}`}
        target="_blank"
        rel="noreferrer"
      >
        افتح واتساب
      </a>
    </>
  );
}
