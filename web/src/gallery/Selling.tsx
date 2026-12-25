import { useState } from 'react';
import { cash, lbp, usd } from '../domain/money.ts';
import { Button, Card, CartLine, Chips, Key, Money, MoneyKeys, ProductTile, TwoPrices } from '../ui/index.ts';
import { Chapter, Show } from './Show.tsx';

const nothing = () => {};

function Tiles() {
  const [qty, setQty] = useState(2);
  const none = { qty: 0, onAdd: nothing };
  return (
    <Show name="ProductTile" says="كبسة بتزيد غرض على الفاتورة. اللون من الفئة." wide>
      <div className="mh-tiles">
        <ProductTile
          name="خبز عربي"
          price={usd(75)}
          left="باقي 44"
          color="bakery"
          qty={qty}
          onAdd={() => setQty(qty + 1)}
        />
        <ProductTile
          name="حليب 1 ليتر"
          price={usd(190)}
          left="باقي 15"
          color="dairy"
          qty={120}
          onAdd={nothing}
        />
        <ProductTile name="قهوة 200 غ" price={usd(400)} left="باقي 7" color="drinks" {...none} />
        <ProductTile name="سكر 1 كيلو" price={usd(140)} left="باقي 6" low color="food" {...none} />
        <ProductTile name="صابون جلي" price={usd(180)} left="خلص" low color="clean" {...none} />
        <ProductTile name="غرض ما انعدّ واسمه طويل كتير" price={usd(1250050)} color="other" {...none} />
      </div>
    </Show>
  );
}

function Lines() {
  const [qty, setQty] = useState(2);
  return (
    <Show name="CartLine" says="«−» على واحد بيشيل الغرض. ما في زر حذف ولا سؤال.">
      <Card>
        <div className="show__stack">
          <CartLine
            name="خبز عربي"
            sum={usd(75 * qty)}
            qty={qty}
            onMore={() => setQty(qty + 1)}
            onLess={() => setQty(Math.max(1, qty - 1))}
          />
          <CartLine name="لبنة 500 غ" sum={usd(325)} qty={1} onMore={nothing} onLess={nothing} />
          <CartLine
            name="محارم معطّرة علبة كبيرة 200"
            sum={usd(26400)}
            qty={120}
            onMore={nothing}
            onLess={nothing}
          />
        </div>
      </Card>
    </Show>
  );
}

function Paying() {
  const [paid, setPaid] = useState({ u: 0, l: 0 });
  return (
    <Show name="MoneyKeys" says="كل كبسة بتزيد على اللي قبلها. الأخضر دولار، والأزرق ليرة.">
      <Card>
        <MoneyKeys
          onUsd={(c) => setPaid({ ...paid, u: paid.u + c })}
          onLbp={(l) => setPaid({ ...paid, l: paid.l + l })}
          onExact={() => setPaid({ u: 665, l: 0 })}
        />
        <p>
          وصلك <Money>{cash(paid)}</Money>
        </p>
      </Card>
    </Show>
  );
}

const CATEGORIES = [
  { id: 'all', label: 'الكل' },
  { id: 'bakery', label: 'خبز' },
  { id: 'dairy', label: 'ألبان وبيض' },
  { id: 'drinks', label: 'مشروبات' },
  { id: 'food', label: 'مونة' },
  { id: 'clean', label: 'تنظيف' },
];
const EXPENSES = ['كهربا', 'إيجار', 'معاش', 'توصيل', 'غيرو'].map((x) => ({ id: x, label: x }));
const DISCOUNTS = [
  { id: 0, label: 'بلا' },
  { id: 5, label: '5%' },
  { id: 10, label: '10%' },
];
const DAYS = ['اليوم', 'مبارح', '7 أيام'].map((x) => ({ id: x, label: x }));
function Choices() {
  const [category, setCategory] = useState('all');
  const [expense, setExpense] = useState('كهربا');
  const [discount, setDiscount] = useState(0);
  const [day, setDay] = useState('اليوم');
  return (
    <Show name="Chips" says="اختيار واحد من كم شي. دايماً في واحد مختار.">
      <Chips label="الفئة" options={CATEGORIES} value={category} onChange={setCategory} />
      <Card>
        <Chips label="النوع" look="fill" options={EXPENSES} value={expense} onChange={setExpense} />
        <Chips label="حسم" look="equal" options={DISCOUNTS} value={discount} onChange={setDiscount} />
      </Card>
      <div className="show__ink">
        <Chips label="اليوم" look="ink" options={DAYS} value={day} onChange={setDay} />
      </div>
    </Show>
  );
}

function Buttons() {
  return (
    <Show name="Button" says="فعل بكلمة أو تنين. زر أساسي واحد بكل شاشة." wide>
      <div className="show__line">
        <Button kind="main">قبض</Button>
        <Button kind="main" disabled>
          قبض
        </Button>
        <Button kind="done">تمّت البيعة</Button>
        <Button kind="done" disabled>
          تمّت البيعة
        </Button>
      </div>
      <div className="show__line">
        <Button kind="action">احفظ</Button>
        <Button>اطبع الوصل</Button>
        <Button disabled>خالص</Button>
        <Button kind="debt">عالدفتر</Button>
        <Button kind="danger">رجّع البيعة</Button>
        <Button kind="ok">دفع</Button>
        <Button kind="ink">شوف المحل</Button>
        <Button kind="sun">نزّله على هالجهاز</Button>
        <Button kind="white">نزّل Excel</Button>
        <Button kind="link">غلطت؟ تراجع عن البيعة</Button>
        <Button small>رجوع</Button>
        <Button small kind="debt">
          علّقها
        </Button>
      </div>
      <Button kind="main" wide>
        زبون جديد
      </Button>
    </Show>
  );
}

function Amounts() {
  return (
    <>
      <Show name="Money" says="الأرقام و$ بيبقوا بترتيبهن بين الكلمات.">
        <div data-testid="bidi" className="show__bidi">
          <div>
            المجموع <Money>{usd(123456)}</Money> كاش
          </div>
          <div>
            الباقي <Money>$1,234.56</Money> عالدفتر
          </div>
        </div>
        <Card>
          <p className="mh-amount">
            <Money>{usd(665)}</Money>
          </p>
          <p>
            رجّعلو: <Money>{cash({ u: 300, l: 31_000 })}</Money>، يعني <Money>{lbp(299_500)}</Money>
          </p>
          <p>
            ناقص <Money>{usd(-1250)}</Money>
          </p>
        </Card>
      </Show>
      <Show name="TwoPrices" says="السعر بالدولار، وتحتو بالليرة.">
        <TwoPrices other={lbp(595_000)}>{usd(665)}</TwoPrices>
      </Show>
    </>
  );
}

export function Selling() {
  return (
    <Chapter title="بيع">
      <Buttons />
      <Tiles />
      <Lines />
      <Paying />
      <Show name="Key" says="مفتاح لحاله، لما الفئات غير هيك.">
        <Card>
          <div className="mh-keys__row">
            <Key kind="usd" onClick={nothing}>
              $20
            </Key>
            <Key kind="lira" onClick={nothing}>
              مليون
            </Key>
            <Key kind="ink" onClick={nothing}>
              +12
            </Key>
            <Key kind="usd" disabled onClick={nothing}>
              كلّن
            </Key>
          </div>
        </Card>
      </Show>
      <Choices />
      <Amounts />
    </Chapter>
  );
}
