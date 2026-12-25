import { useState } from 'react';
import { usd } from '../domain/money.ts';
import {
  AlertRow,
  AskCard,
  BarChart,
  Button,
  Card,
  DoneMark,
  Empty,
  Facts,
  Icon,
  KpiStrip,
  ListRow,
  Logo,
  Money,
  Nav,
  RankList,
  Table,
  type NavItem,
} from '../ui/index.ts';
import { PATHS, type IconName } from '../ui/icons.ts';
import { Chapter, Show } from './Show.tsx';

const nothing = () => {};

type Page = 'sell' | 'invoices' | 'stock' | 'debts' | 'expenses' | 'drawer' | 'reports' | 'settings';
const PAGES: NavItem<Page>[] = [
  { id: 'sell', label: 'بيع', icon: 'sell' },
  { id: 'invoices', label: 'فواتير', icon: 'invoices' },
  { id: 'stock', label: 'بضاعة', icon: 'stock' },
  { id: 'debts', label: 'الدفتر', icon: 'debts' },
  { id: 'expenses', label: 'مصاريف', icon: 'expenses' },
  { id: 'drawer', label: 'الصندوق', icon: 'drawer' },
  { id: 'reports', label: 'تقارير', icon: 'reports' },
  { id: 'settings', label: 'إعدادات', icon: 'settings' },
];
const WIDE: NavItem<'home' | 'shops'>[] = [
  { id: 'home', label: 'نظرة عامة', icon: 'reports', count: 4 },
  { id: 'shops', label: 'المحلات', icon: 'shop' },
];
function Places() {
  const [page, setPage] = useState<Page | 'more'>('sell');
  const title = PAGES.find((p) => p.id === page)?.label ?? 'المزيد';
  return (
    <Show name="Nav" says="على اليمين، وتحت 820px بينزل لتحت والباقي ورا «المزيد»." wide>
      <div className="mh-app show__app">
        <Nav items={PAGES} phone={['sell', 'stock', 'debts', 'reports']} current={page} onGo={setPage} />
        <div className="show__page">
          <p className="mh-title">{title}</p>
        </div>
      </div>
      <div className="mh-app show__app">
        <Nav title="الإدارة" items={WIDE} current="home" onGo={nothing} />
        <div className="show__page">مع عنوان، الكلمة بتصير حدّ الأيقونة. والرقم قديش في ناطرين.</div>
      </div>
    </Show>
  );
}

const STOCK = [
  { name: 'سكر 1 كيلو', cost: 115, price: 140, left: 6, low: true },
  { name: 'محارم', cost: 160, price: 220, left: 3, low: true },
  { name: 'خبز عربي', cost: 60, price: 75, left: 44, low: false },
  { name: 'حليب 1 ليتر', cost: 155, price: 190, left: 15, low: false },
];
type Item = (typeof STOCK)[number];
const COLUMNS = [
  { id: 'name', label: 'الغرض', width: '40%', cell: (r: Item) => r.name },
  { id: 'cost', label: 'الكلفة', cell: (r: Item) => <Money>{usd(r.cost)}</Money> },
  { id: 'price', label: 'السعر', cell: (r: Item) => <Money>{usd(r.price)}</Money> },
  { id: 'left', label: 'الباقي', cell: (r: Item) => <b className={r.low ? 'mh-danger' : ''}>{r.left}</b> },
];
function Tables() {
  const [chosen, setChosen] = useState('سكر 1 كيلو');
  const same = { columns: COLUMNS, rowKey: (r: Item) => r.name };
  return (
    <Show name="Table" says="أول خانة هي الاسم، وفيها منختار السطر." wide>
      <Table caption="البضاعة" {...same} rows={STOCK} selected={chosen} onPick={(r) => setChosen(r.name)} />
      <Table caption="بضاعة قرّبت تخلص" {...same} rows={STOCK.slice(0, 2)} minWidth={560} />
      <Table caption="نتيجة التفتيش" {...same} rows={[]} empty="ما في غرض بهالاسم" />
    </Show>
  );
}

function Rows() {
  return (
    <>
      <Show name="ListRow" says="سطر بلايحة. زر إذا بينفتح.">
        <Card flush>
          <ListRow
            title="فاتورة 1065"
            meta="18:42 · كاش دولار · رنا"
            value={usd(665)}
            selected
            onPick={nothing}
          />
          <ListRow title="فاتورة 1064" meta="18:20 · عالدفتر · رنا" value={usd(2400)} onPick={nothing} />
          <ListRow title="الفرن" meta="ما إلو شي" />
        </Card>
      </Show>
      <Show name="Card" says="كل شي على كرت. العنوان، وشي صغير بآخره.">
        <Card title="مصاريف اليوم" side={<b className="mh-title">{usd(1700)}</b>}>
          <p>كهربا وتوصيل.</p>
        </Card>
        <Card tone="ink" title="تطبيق على الشاشة">
          <p>بيفتح على كل الشاشة، بلا متصفّح.</p>
          <Button kind="sun">نزّله على هالجهاز</Button>
        </Card>
        <Card tone="sun">
          <p>
            إلك برّا <b>{usd(7980)}</b>
          </p>
        </Card>
        <Card tone="ok">
          <p>كلو تمام. ريّح راسك.</p>
        </Card>
      </Show>
      <Show name="Facts" says="اسم وقيمة، سطر ورا سطر.">
        <Card title="كيف دفعوا">
          <Facts
            rows={[
              { label: 'كاش دولار', value: usd(9510) },
              { label: 'كاش ليرة', value: usd(4240) },
              { label: 'بطاقة', value: usd(4195) },
            ]}
          />
        </Card>
      </Show>
    </>
  );
}

const day = (label: string, value: number) => ({ label, value, text: `$${value}` });
const HOURS = [day('8', 34), day('10', 19), day('12', 32), day('14', 47), day('16', 23), day('18', 46)];
const WEEK = [
  day('الجمعة', 1212),
  day('السبت', 1188),
  day('الأحد', 0),
  day('الاثنين', 1179),
  day('الثلاثاء', 967),
  day('الأربعاء', 1192),
  day('اليوم', 201),
];
function Figures() {
  return (
    <>
      <Show name="KpiStrip" says="مرة وحدة بالشاشة، والمبيعات أول شي." wide>
        <KpiStrip
          items={[
            { label: 'المبيعات', value: usd(20100) },
            { label: 'الربح قبل المصاريف', value: usd(3767) },
            { label: 'المصاريف', value: usd(1700) },
            { label: 'عدد الفواتير', value: '24' },
            { label: 'معدّل الفاتورة', value: usd(838) },
          ]}
        />
        <KpiStrip
          light
          items={[
            { label: 'محلات عنا', value: '12', note: '2 منهن تجربة' },
            { label: 'بدهن انتباه', value: '4', note: 'اتصال أو اشتراك' },
          ]}
        />
      </Show>
      <Show name="BarChart" says="الوقت من اليمين للشمال. لحد 8 أعمدة." wide>
        <BarChart title="المبيعات حسب الساعة" bars={HOURS} />
        <BarChart title="المبيعات حسب اليوم" bars={WEEK} />
      </Show>
      <Show name="RankList" says="الأكتر أول شي. لحد 5.">
        <RankList
          title="أكتر شي انباع"
          rows={[
            { label: 'خبز عربي', value: 14 },
            { label: 'زيت 1.8 ليتر', value: 12 },
            { label: 'لبنة 500 غ', value: 11 },
            { label: 'توست', value: 0 },
          ]}
        />
      </Show>
    </>
  );
}

function Notices() {
  return (
    <>
      <Show name="AskCard" says="سؤال لصاحب المحل، وجوابه كبسة.">
        <AskCard
          title="حليب قرّب يخلص، باقي 4"
          hint="بالعادة بتطلب 24"
          yes={{ label: 'اطلب 24', onClick: nothing }}
          no={{ label: 'بعدين', onClick: nothing }}
        />
      </Show>
      <Show name="AlertRow" says="محل بدو انتباه، مع السبب والحل.">
        <AlertRow
          title="ملحمة السلام"
          reason="بلا اتصال من 5 ساعات. 46 بيعة محفوظة عنده وناطرة"
          action={{ label: 'شوف المحل', onClick: nothing }}
        />
        <AlertRow
          tone="debt"
          title="دكان الزاوية"
          reason="اشتراكه متأخر 3 أيام. البيع عنده بيضل ماشي"
          action={{ label: 'سجّل دفعة', onClick: nothing }}
        />
      </Show>
      <Show name="Empty" says="ما في شي بعد: منقول شو أول خطوة.">
        <Card>
          <Empty
            icon="stock"
            title="ما في بضاعة بعد"
            hint="زيد أول غرض، أو جيب اللايحة من Excel"
            action={<Button kind="action">غرض جديد</Button>}
          />
        </Card>
      </Show>
    </>
  );
}

function Signs() {
  return (
    <>
      <Show name="Icon" says="دايماً معها كلمة." wide>
        <Card>
          <div className="show__icons">
            {(Object.keys(PATHS) as IconName[]).map((name) => (
              <div key={name} dir="ltr">
                <Icon name={name} />
                {name}
              </div>
            ))}
          </div>
        </Card>
      </Show>
      <Show name="DoneMark" says="خلصت البيعة.">
        <DoneMark />
      </Show>
      <Show name="Logo" says="ما منغيّر ألوانه وما منميّله.">
        <Logo />
      </Show>
    </>
  );
}

export function Seeing() {
  return (
    <>
      <Chapter title="أقسام ولوايح">
        <Places />
        <Tables />
        <Rows />
      </Chapter>
      <Chapter title="أرقام وتنبيهات">
        <Figures />
        <Notices />
      </Chapter>
      <Chapter title="إشارات">
        <Signs />
      </Chapter>
    </>
  );
}
