// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AskCard,
  BarChart,
  Button,
  CartLine,
  Chips,
  Field,
  ListRow,
  Money,
  MoneyKeys,
  Nav,
  NumberPad,
  PersonButton,
  PinPad,
  ProductTile,
  RankList,
  Switch,
  Table,
} from '../src/ui/index.ts';

afterEach(cleanup);
const button = (name: string | RegExp) => screen.getByRole('button', { name });

describe('Button', () => {
  it('never submits a form by accident, and says nothing when disabled', async () => {
    const tap = vi.fn();
    render(
      <Button kind="main" disabled onClick={tap}>
        قبض
      </Button>,
    );
    expect(button('قبض').getAttribute('type')).toBe('button');
    await userEvent.click(button('قبض'));
    expect(tap).not.toHaveBeenCalled();
  });
});

describe('ProductTile', () => {
  it('reads name, price, what is left and how many are in the invoice', async () => {
    const add = vi.fn();
    render(<ProductTile name="خبز عربي" price="$0.75" left="باقي 44" color="bakery" qty={2} onAdd={add} />);
    await userEvent.click(button(/خبز عربي.*\$0\.75.*باقي 44.*2 بالفاتورة/));
    expect(add).toHaveBeenCalledOnce();
  });
  it('hides the count when none is in the invoice', () => {
    render(<ProductTile name="توست" price="$1.50" color="bakery" qty={0} onAdd={() => {}} />);
    expect(screen.queryByText(/بالفاتورة/)).toBeNull();
  });
});

describe('CartLine', () => {
  it('names the item on both buttons', async () => {
    const more = vi.fn();
    const less = vi.fn();
    render(<CartLine name="توست" sum="$3.00" qty={2} onMore={more} onLess={less} />);
    await userEvent.click(button('زيد توست'));
    await userEvent.click(button('نقّص توست'));
    expect([more.mock.calls.length, less.mock.calls.length]).toEqual([1, 1]);
  });
});

describe('Chips', () => {
  it('presses exactly the chosen one', async () => {
    const pick = vi.fn();
    const options = [
      { id: 'day', label: 'اليوم' },
      { id: 'week', label: '7 أيام' },
    ];
    render(<Chips label="الفترة" options={options} value="day" onChange={pick} />);
    const group = within(screen.getByRole('group', { name: 'الفترة' }));
    expect(group.getAllByRole('button', { pressed: true }).map((b) => b.textContent)).toEqual(['اليوم']);
    await userEvent.click(button('7 أيام'));
    expect(pick).toHaveBeenCalledWith('week');
  });
});

describe('Switch', () => {
  it('is a switch and asks for the opposite', async () => {
    const change = vi.fn();
    render(
      <Switch checked onChange={change}>
        اطبع وصل لكل بيعة
      </Switch>,
    );
    const box = screen.getByRole('switch', { name: 'اطبع وصل لكل بيعة' });
    expect(box.getAttribute('aria-checked')).toBe('true');
    await userEvent.click(box);
    expect(change).toHaveBeenCalledWith(false);
  });
});

describe('Field', () => {
  it('gives the typed text, and ties the error to the input', async () => {
    const change = vi.fn();
    render(<Field label="السعر" value="" onChange={change} inputMode="decimal" error="اكتب السعر" />);
    const input = screen.getByLabelText('السعر');
    await userEvent.type(input, '7');
    expect(change).toHaveBeenCalledWith('7');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    const note = document.getElementById(input.getAttribute('aria-describedby') ?? '');
    expect(note?.textContent).toBe('اكتب السعر');
  });
});

describe('MoneyKeys', () => {
  it('gives cents for dollars, whole lira for lira, and the exact amount', async () => {
    const usd = vi.fn();
    const lbp = vi.fn();
    const exact = vi.fn();
    render(<MoneyKeys onUsd={usd} onLbp={lbp} onExact={exact} />);
    await userEvent.click(button('$20'));
    await userEvent.click(button('500 ألف'));
    await userEvent.click(button('مزبوط'));
    expect(usd.mock.calls).toEqual([[2000]]);
    expect(lbp.mock.calls).toEqual([[500_000]]);
    expect(exact).toHaveBeenCalledOnce();
  });
});

function Pad({ extra }: { extra?: '.' | '000' }) {
  const [value, setValue] = useState('');
  return (
    <>
      <output>{value}</output>
      <NumberPad label="المبلغ" value={value} onChange={setValue} extra={extra} />
    </>
  );
}
const shown = () => screen.getByRole('status').textContent;

describe('NumberPad', () => {
  it('writes an amount with at most two decimals and one point', async () => {
    render(<Pad extra="." />);
    for (const k of ['1', '2', '.', '5', '.', '0', '9']) await userEvent.click(button(k));
    expect(shown()).toBe('12.50');
    await userEvent.click(button('امحي'));
    expect(shown()).toBe('12.5');
  });
  it('starts a fraction with a zero and drops useless zeros', async () => {
    render(<Pad extra="." />);
    for (const k of ['0', '0', '7']) await userEvent.click(button(k));
    expect(shown()).toBe('7');
    await userEvent.click(button('امحي'));
    await userEvent.click(button('.'));
    expect(shown()).toBe('0.');
  });
  it('adds thousands for lira, and takes the keyboard too', async () => {
    render(<Pad extra="000" />);
    await userEvent.click(button('5'));
    await userEvent.click(button('000'));
    await userEvent.keyboard('12{Backspace}');
    expect(shown()).toBe('50001');
  });
});

describe('the keyboard on a pad', () => {
  it('writes nothing more with Enter after typing', async () => {
    render(<Pad />);
    act(() => button('5').focus());
    await userEvent.keyboard('12{Enter}');
    expect(shown()).toBe('12');
  });
  it('still presses the key it is on with Enter', async () => {
    render(<Pad />);
    act(() => button('5').focus());
    await userEvent.keyboard('{Enter}{Enter}');
    expect(shown()).toBe('55');
  });
  it('leaves shortcuts alone and reads Arabic digits and points', async () => {
    render(<Pad extra="." />);
    act(() => button('5').focus());
    await userEvent.keyboard('{Control>}1{/Control}{Alt>}2{/Alt}{Meta>}3{/Meta}');
    expect(shown()).toBe('');
    await userEvent.keyboard('٣٫۴');
    expect(shown()).toBe('3.4');
  });
  it('has the focus from the start when asked', async () => {
    const done = vi.fn();
    render(<PinPad focusHere onDone={done} />);
    await userEvent.keyboard('1234');
    expect(done.mock.calls).toEqual([['1234']]);
  });
  it('keeps working after a wrong PIN that took time to check', async () => {
    const done = vi.fn();
    const { rerender } = render(<PinPad onDone={done} />);
    for (const k of ['1', '2', '3', '4']) {
      act(() => button(k).focus());
      await userEvent.keyboard('{Enter}');
    }
    rerender(<PinPad onDone={done} disabled />);
    await userEvent.keyboard('9');
    rerender(<PinPad onDone={done} message="الرقم غلط" />);
    await userEvent.keyboard('5678');
    expect(done.mock.calls).toEqual([['1234'], ['5678']]);
  });
});

describe('PersonButton', () => {
  it('says who is chosen', async () => {
    const pick = vi.fn();
    render(<PersonButton name="رنا" chosen onPick={pick} />);
    expect(button('رنا').getAttribute('aria-pressed')).toBe('true');
    await userEvent.click(button('رنا'));
    expect(pick).toHaveBeenCalledOnce();
  });
});

describe('RankList', () => {
  it('reads each name with its number, and the first bar is full', () => {
    const rows = [
      { label: 'خبز عربي', value: 14 },
      { label: 'توست', value: 7, text: '7 ربطات' },
    ];
    render(<RankList title="أكتر شي انباع" rows={rows} />);
    const items = within(screen.getByRole('list', { name: 'أكتر شي انباع' })).getAllByRole('listitem');
    expect(items.map((i) => i.textContent)).toEqual(['خبز عربي 14', 'توست 7 ربطات']);
    const wide = [...document.querySelectorAll<HTMLElement>('.mh-rank__bar')].map((b) =>
      b.style.getPropertyValue('--w'),
    );
    expect(wide).toEqual(['100%', '50%']);
  });
});

describe('PinPad', () => {
  it('gives the PIN after the fourth digit and empties itself', async () => {
    const done = vi.fn();
    render(<PinPad onDone={done} />);
    for (const k of ['1', '2', '3']) await userEvent.click(button(k));
    expect(screen.getByRole('status').textContent).toContain('3 من 4');
    expect(done).not.toHaveBeenCalled();
    await userEvent.click(button('4'));
    expect(done.mock.calls).toEqual([['1234']]);
    expect(screen.getByRole('status').textContent).toContain('0 من 4');
  });
  it('takes nothing while it waits, and says why', async () => {
    const done = vi.fn();
    render(<PinPad onDone={done} disabled message="نطور 30 ثانية" />);
    await userEvent.click(button('1'));
    expect(screen.getByRole('status').textContent).toContain('0 من 4');
    expect(screen.getByText('نطور 30 ثانية')).toBeTruthy();
  });
});

describe('Nav', () => {
  const items = [
    { id: 'sell', label: 'بيع', icon: 'sell' },
    { id: 'debts', label: 'الدفتر', icon: 'debts' },
    { id: 'settings', label: 'إعدادات', icon: 'settings' },
  ] as const;
  it('marks where we are', async () => {
    const go = vi.fn();
    render(<Nav items={items} current="debts" onGo={go} />);
    expect(button('الدفتر').getAttribute('aria-current')).toBe('page');
    await userEvent.click(button('بيع'));
    expect(go).toHaveBeenCalledWith('sell');
    expect(screen.queryByRole('button', { name: 'المزيد' })).toBeNull();
  });
  it('puts the rest behind «المزيد» and marks it when we are there', () => {
    render(<Nav items={items} phone={['sell', 'debts']} current="settings" onGo={() => {}} />);
    expect(button('المزيد').getAttribute('aria-current')).toBe('page');
  });
});

describe('Table', () => {
  const columns = [
    { id: 'name', label: 'الغرض', cell: (r: { name: string }) => r.name },
    { id: 'left', label: 'الباقي', cell: () => 4 },
  ];
  it('has a caption, row headers, and a button to pick a row', async () => {
    const pick = vi.fn();
    const rows = [{ name: 'خبز' }, { name: 'حليب' }];
    render(
      <Table
        caption="البضاعة"
        columns={columns}
        rows={rows}
        rowKey={(r) => r.name}
        selected="حليب"
        onPick={pick}
      />,
    );
    const table = within(screen.getByRole('table', { name: 'البضاعة' }));
    expect(table.getAllByRole('columnheader').map((h) => h.textContent)).toEqual(['الغرض', 'الباقي']);
    expect(table.getByRole('rowheader', { name: 'خبز' })).toBeTruthy();
    expect(table.getByRole('button', { pressed: true }).textContent).toBe('حليب');
    await userEvent.click(table.getByRole('button', { name: 'خبز' }));
    expect(pick).toHaveBeenCalledWith(rows[0]);
  });
  it('says so when there is nothing', () => {
    render(<Table caption="البضاعة" columns={columns} rows={[]} rowKey={(r) => r.name} empty="ما في شي" />);
    expect(screen.getByText('ما في شي')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

describe('BarChart', () => {
  it('has the same numbers in a table for a screen reader', () => {
    const bars = [
      { label: '8', value: 3400, text: '$34' },
      { label: '10', value: 1900, text: '$19' },
    ];
    render(<BarChart title="المبيعات حسب الساعة" bars={bars} />);
    const table = screen.getByRole('table', { name: 'المبيعات حسب الساعة' });
    const rows = within(table).getAllByRole('row').slice(1);
    expect(rows.map((r) => r.textContent)).toEqual(['8$34', '10$19']);
  });
  it('stands with no sales at all', () => {
    render(<BarChart title="المبيعات" bars={[{ label: '8', value: 0, text: '$0' }]} />);
    expect(document.querySelector<HTMLElement>('.mh-bar')?.style.getPropertyValue('--h')).toBe('0');
  });
});

describe('AskCard and ListRow', () => {
  it('answers with one tap', async () => {
    const yes = vi.fn();
    const no = vi.fn();
    render(
      <AskCard
        title="حليب قرّب يخلص"
        yes={{ label: 'اطلب 24', onClick: yes }}
        no={{ label: 'بعدين', onClick: no }}
      />,
    );
    await userEvent.click(button('اطلب 24'));
    await userEvent.click(button('بعدين'));
    expect([yes.mock.calls.length, no.mock.calls.length]).toEqual([1, 1]);
  });
  it('is a button only when it can be picked', () => {
    render(<ListRow title="فاتورة 1065" value="$6.65" />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});

describe('Money', () => {
  it('is cut off from the direction of the words around it', () => {
    render(<Money>$1,234.56</Money>);
    expect(screen.getByText('$1,234.56').tagName).toBe('BDI');
  });
});
