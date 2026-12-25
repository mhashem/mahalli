import { useState, type FormEvent } from 'react';
import { useTill } from '../../app/useTill.ts';
import type { Item } from '../../domain/events.ts';
import { MAX_ID, MAX_NAME } from '../../domain/limits.ts';
import { Button, Chips, Field } from '../../ui/index.ts';
import { SHELVES } from '../sell/find.ts';
import { atLoss, problemOf, textOf, toSave, type ItemText, type Wrong } from './form.ts';
import { useReceive } from './Receive.tsx';
import { useGoods } from './useGoods.ts';

/**
 * Only what was typed is kept here. Every other box shows what is true now, so a sale on another till in the
 * meantime moves the count under the eyes of the person, and saving a price never writes an old count.
 */
function useItemForm(item: Item | null, start: Partial<ItemText>, onSaved: (id: string) => void) {
  const { newest } = useTill();
  const save = useGoods();
  const [typed, setTyped] = useState(start);
  const [wrong, setWrong] = useState<Wrong>({});
  const type = (box: keyof ItemText) => (text: string) => {
    setTyped((t) => ({ ...t, [box]: text }));
    setWrong((w) => ({ ...w, [box]: problemOf(box, text) }));
  };
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const { items } = newest();
    const now = items.find((i) => i.id === item?.id) ?? null;
    let id = item?.id ?? '';
    const result = toSave(typed, now, items, () => (id = crypto.randomUUID()));
    if ('wrong' in result) return setWrong(result.wrong);
    if (!(await save(result.bodies, 'انحفظ'))) return;
    setTyped({});
    onSaved(id);
  };
  return { text: { ...textOf(item), ...typed }, wrong, type, submit };
}

export interface ItemFormProps {
  /** Null: a new one */
  item: Item | null;
  /** What is known already of a new one: its barcode, or the name someone looked for */
  start?: Partial<ItemText>;
  onSaved: (id: string) => void;
  onRemoved: () => void;
}
export function ItemForm({ item, start = {}, onSaved, onRemoved }: ItemFormProps) {
  const { text, wrong, type, submit } = useItemForm(item, start, onSaved);
  const receive = useReceive(item);
  const save = useGoods();
  const box = (name: Exclude<keyof ItemText, 'cat'>) => ({
    value: text[name],
    onChange: type(name),
    error: wrong[name],
  });
  const remove = async () => {
    if (item && (await save([{ type: 'itemRemoved', itemId: item.id }], `انشال ${item.name}`))) onRemoved();
  };
  return (
    <>
      <form className="item-form" onSubmit={submit}>
        <h2 className="side__title">{item?.name ?? 'غرض جديد'}</h2>
        <Field label="الاسم" maxLength={MAX_NAME} {...box('name')} />
        <Field label="سعر البيع بالدولار" inputMode="decimal" {...box('price')} />
        <Field
          label="الكلفة بالدولار"
          inputMode="decimal"
          hint={atLoss(text) ? 'الكلفة أكبر من سعر البيع' : undefined}
          {...box('cost')}
        />
        <Field
          label="الباقي (جرد)"
          inputMode="numeric"
          hint={item?.stock == null ? 'فيك تتركه فاضي إذا ما عدّيته' : undefined}
          {...box('stock')}
        />
        <Field label="نبّهني لما يوصل لـ" inputMode="numeric" {...box('min')} />
        {receive.keys}
        <Field label="barcode" dir="ltr" maxLength={MAX_ID} {...box('barcode')} />
        <p className="side__ask">الرف</p>
        <Chips label="الرف" look="fill" options={SHELVES} value={text.cat} onChange={type('cat')} />
        {item && (
          <Button kind="link" small onClick={() => void remove()}>
            شيل الغرض
          </Button>
        )}
        <div className="item-form__save">
          <Button kind="action" type="submit" className="save" wide>
            احفظ
          </Button>
        </div>
      </form>
      {receive.sheet}
    </>
  );
}
