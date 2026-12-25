import { useToast } from '../../app/ToastHost.tsx';
import { useTill } from '../../app/useTill.ts';
import type { Options as All } from '../../domain/events.ts';
import { Card, Switch } from '../../ui/index.ts';

const SAYS: { id: keyof All; text: string }[] = [
  { id: 'print', text: 'اطبع وصل لكل بيعة' },
  { id: 'cashierDiscount', text: 'الكاشير بيقدر يعمل حسم' },
  { id: 'blindCount', text: 'الكاشير بيعدّ بلا ما يشوف الرقم' },
];

/** For the whole shop, on every till. The switch itself is the way back. */
export function Options() {
  const { state, newest, record } = useTill();
  const say = useToast();
  const turn = (id: keyof All, on: boolean) =>
    record({ type: 'optionsSet', options: { ...newest().options, [id]: on } }).catch((e: unknown) =>
      say(e instanceof Error ? e.message : String(e)),
    );
  return (
    <Card title="كيف بيشتغل">
      {SAYS.map(({ id, text }) => (
        <Switch key={id} checked={state.options[id]} onChange={(on) => void turn(id, on)}>
          {text}
        </Switch>
      ))}
    </Card>
  );
}
