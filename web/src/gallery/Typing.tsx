import { useState } from 'react';
import { useToast } from '../app/ToastHost.tsx';
import {
  Button,
  Card,
  Dialog,
  Field,
  ListRow,
  NumberPad,
  PersonButton,
  PinPad,
  SearchField,
  Select,
  Sheet,
  Switch,
  TextArea,
  Toast,
} from '../ui/index.ts';
import { Chapter, Show } from './Show.tsx';

const nothing = () => {};

function Fields() {
  const [price, setPrice] = useState('0.75');
  const [rate, setRate] = useState('89500');
  const [phone, setPhone] = useState('+961 70 000 000');
  return (
    <Show name="Field" says="الاسم دايماً ظاهر فوق الحقل.">
      <Card>
        <Field label="سعر البيع بالدولار" inputMode="decimal" value={price} onChange={setPrice} />
        <Field label="الاسم" value="" onChange={nothing} error="اكتب الاسم" />
        <Field
          label="نبّهني لما يوصل لـ"
          inputMode="numeric"
          value="5"
          onChange={nothing}
          hint="بيصير لونه أحمر"
        />
        <Field label="رقم التلفون" type="tel" value={phone} onChange={setPhone} />
        <Field label="المحل" value="ميني ماركت الضيعة" onChange={nothing} disabled />
        <Field label="قديش الدولار بالليرة" big inputMode="numeric" value={rate} onChange={setRate} />
      </Card>
    </Show>
  );
}

type What = 'name' | 'price';
function Lists() {
  const [text, setText] = useState('خبز\t0.75');
  const [what, setWhat] = useState<What>('name');
  return (
    <>
      <Show name="TextArea" says="لأكتر من سطر، متل لايحة من برنامج تاني.">
        <TextArea label="لزّق هون" value={text} onChange={setText} />
      </Show>
      <Show name="Select" says="لما الخيارات أكتر من إنّا نحطّها أزرار.">
        <Select
          label="العمود 1"
          hint="خبز، حليب"
          options={[
            { id: 'name', label: 'الاسم' },
            { id: 'price', label: 'السعر' },
          ]}
          value={what}
          onChange={setWhat}
        />
      </Show>
    </>
  );
}

function Pads() {
  const [amount, setAmount] = useState('12.5');
  const [message, setMessage] = useState('');
  const [checking, setChecking] = useState(false);
  const check = () => {
    setMessage('');
    setChecking(true);
    setTimeout(() => {
      setChecking(false);
      setMessage('الرقم غلط، جرّب مرة تانية');
    }, 300);
  };
  return (
    <>
      <Show name="NumberPad" says="لما بدو رقم غير الفئات. لليرة، «000» محل النقطة.">
        <Card>
          <p className="mh-amount" dir="ltr">
            {amount || '0'}
          </p>
          <NumberPad label="المبلغ" extra="." value={amount} onChange={setAmount} />
        </Card>
      </Show>
      <Show name="PinPad" says="4 أرقام، وبيفتح لحاله. على أرضية غامقة.">
        <div className="show__ink">
          <PinPad message={message} disabled={checking} onDone={check} />
        </div>
      </Show>
    </>
  );
}

function People() {
  const [who, setWho] = useState('صاحب المحل');
  return (
    <Show name="PersonButton" says="مين عم يشتغل، فوق الرقم السري.">
      <div className="show__ink">
        <div className="mh-people">
          {['صاحب المحل', 'رنا'].map((name) => (
            <PersonButton key={name} name={name} chosen={name === who} onPick={() => setWho(name)} />
          ))}
        </div>
      </div>
    </Show>
  );
}

function Switches() {
  const [print, setPrint] = useState(true);
  return (
    <Show name="Switch" says="بيشتغل دغري، بلا زر حفظ.">
      <Card>
        <Switch checked={print} onChange={setPrint}>
          اطبع وصل لكل بيعة
        </Switch>
        <Switch checked={false} onChange={nothing}>
          الكاشير بيقدر يعمل حسم
        </Switch>
        <Switch checked disabled onChange={nothing}>
          الكاشير بيعدّ بلا ما يشوف الرقم
        </Switch>
      </Card>
    </Show>
  );
}

function Overlays() {
  const [open, setOpen] = useState<'sheet' | 'list' | 'dialog' | null>(null);
  const close = () => setOpen(null);
  return (
    <>
      <Show name="Sheet" says="من تحت على التلفون، وعلى الشمال على التابلت.">
        <Button onClick={() => setOpen('sheet')}>افتح Sheet</Button>
        {open === 'sheet' && (
          <Sheet title="زبون جديد" onClose={close}>
            <Field label="الاسم" value="أبو حسن" onChange={nothing} focusHere />
            <Button kind="main" onClick={close}>
              احفظ
            </Button>
          </Sheet>
        )}
        <Button onClick={() => setOpen('list')}>افتح لايحة</Button>
        {open === 'list' && (
          <Sheet title="الزباين" onClose={close}>
            {Array.from({ length: 24 }, (_, i) => (
              <ListRow key={i} title={`زبون ${i + 1}`} value={`${i + 1}`} onPick={close} />
            ))}
          </Sheet>
        )}
      </Show>
      <Show name="Dialog" says="لشي صغير. مش لسؤال «متأكد؟».">
        <Button onClick={() => setOpen('dialog')}>افتح Dialog</Button>
        {open === 'dialog' && (
          <Dialog title="رمز الجهاز" onClose={close}>
            <p>اكتبه على التابلت الجديد. بيضل شغّال 10 دقايق.</p>
            <p className="mh-amount" dir="ltr">
              482 913
            </p>
          </Dialog>
        )}
      </Show>
    </>
  );
}

function Toasts() {
  const say = useToast();
  return (
    <Show name="Toast" says="شو صار، ومعه «تراجع». بيبقى 4 ثواني.">
      <Toast onUndo={nothing}>تسجّلت الدفعة</Toast>
      <Toast>البيع ماشي بلا إنترنت</Toast>
      <Button onClick={() => say('انزاد 12 حليب', () => say('رجعنا متل ما كنا'))}>جرّبه</Button>
    </Show>
  );
}

export function Typing() {
  const [search, setSearch] = useState('');
  return (
    <Chapter title="كتابة وكبس">
      <Fields />
      <Pads />
      <Lists />
      <People />
      <Show name="SearchField" says="الحقل الوحيد اللي اسمه جوّاته.">
        <SearchField label="فتّش عن غرض" value={search} onChange={setSearch} />
      </Show>
      <Switches />
      <Toasts />
      <Overlays />
    </Chapter>
  );
}
