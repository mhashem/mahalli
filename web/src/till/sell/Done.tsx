import { useEffect, useEffectEvent } from 'react';
import { cash } from '../../domain/money.ts';
import type { State } from '../../domain/state.ts';
import { Button, DoneMark, Money } from '../../ui/index.ts';
import { Balance } from '../kit/Balance.tsx';
import { Receipt } from '../receipt/Receipt.tsx';
import { shareReceipt } from '../receipt/text.ts';
import type { SoldEvent } from './flow.ts';
import type { Sale } from './useSale.ts';

/** Printed once by itself when the shop wants that; a reload does not print again. */
let printed = '';

function Said({ sold, state }: { sold: SoldEvent; state: State }) {
  if (sold.pay === 'debt') {
    const who = state.customers.find((c) => c.id === sold.customerId);
    const balance = who?.balance ?? 0;
    return (
      <>
        <h2>تسجّلت عالدفتر</h2>
        <p>
          {`${who?.name ?? ''} ${balance < 0 ? 'بعد' : 'صار عليه'} `}
          <Balance of={balance} />
        </p>
      </>
    );
  }
  return (
    <>
      <h2>تمّت البيعة</h2>
      {sold.pay === 'card' ? (
        <p>انقبضت بالبطاقة</p>
      ) : (
        <p>
          رجّعلو: <Money>{cash({ u: sold.backU, l: sold.backL })}</Money>
        </p>
      )}
    </>
  );
}

export interface DoneProps {
  sold: SoldEvent;
  state: State;
  shop: string;
  sale: Sale;
}
export function Done({ sold, state, shop, sale }: DoneProps) {
  const customer = state.customers.find((c) => c.id === sold.customerId)?.name ?? null;
  const receipt = { sale: sold, shop, customer };
  const wanted = useEffectEvent(() => state.options.print);
  useEffect(() => {
    const fresh = Date.now() - sold.at < 10_000;
    if (!wanted() || !fresh || printed === sold.id) return;
    printed = sold.id;
    window.print();
  }, [sold]);
  return (
    <>
      <output className="done">
        <DoneMark />
        <Said sold={sold} state={state} />
      </output>
      <div className="sell__pair">
        <Button onClick={() => window.print()}>اطبع الوصل</Button>
        <Button onClick={() => void shareReceipt(receipt)}>ابعته للزبون</Button>
      </div>
      <div className="done__space" />
      {sale.undo && (
        <Button kind="link" onClick={sale.undo}>
          غلطت؟ تراجع عن البيعة
        </Button>
      )}
      <Button kind="main" wide onClick={sale.next}>
        زبون جديد
      </Button>
      <Receipt {...receipt} />
    </>
  );
}
