import type { Role } from '../domain/events.ts';
import { Chips, Field } from '../ui/index.ts';
import { isPin, PinField } from './PinField.tsx';
import { phone, ROLES } from './text.ts';
import type { User } from './types.ts';

export interface PersonForm {
  name: string;
  role: Role;
  phone: string;
  password: string;
  pin: string;
}
export const startPerson: PersonForm = { name: '', role: 'cashier', phone: '', password: '', pin: '' };
export const formOf = (u: User): PersonForm => ({
  ...startPerson,
  name: u.name,
  role: u.role,
  phone: phone(u.phone),
});
export type Wrong = Partial<Record<keyof PersonForm, string>>;

/** Who opens this portal needs a phone and a password; who sells needs a PIN. `was`: they are there already. */
export function wrongIn(form: PersonForm, was?: User): Wrong {
  const needsPin = !was && (form.role === 'cashier' || form.pin !== '');
  return {
    ...(!form.name.trim() && { name: 'اكتب الاسم' }),
    ...(form.role !== 'cashier' && wrongSignIn(form, signsIn(was))),
    ...(needsPin && !isPin(form.pin) && { pin: 'لازم يكون 4 أرقام' }),
  };
}
const signsIn = (was?: User) => was !== undefined && was.role !== 'cashier';
const wrongSignIn = ({ phone: typed, password }: PersonForm, hasPassword: boolean): Wrong => ({
  ...(!typed.trim() && { phone: 'اكتب رقم التلفون' }),
  ...([...password].length < 8 && !(hasPassword && password === '') && { password: 'اكتب 8 أحرف أو أكتر' }),
});
/** Only what was filled in: the server keeps the rest as it was. */
export const bodyOf = ({ name, role, phone: typed, password, pin }: PersonForm) => ({
  name,
  role,
  ...(role !== 'cashier' && typed.trim() && { phone: typed }),
  ...(role !== 'cashier' && password && { password }),
  ...(pin && { pin }),
});

const CHOICES = (Object.keys(ROLES) as Role[]).map((id) => ({ id, label: ROLES[id] }));
const MAY: Record<Role, string> = {
  cashier: 'بيبيع عالكاسة، وما بيفوت لهون.',
  manager: 'بيبيع، وبيفوت لهون يشوف فروعو بس.',
  owner: 'بيشوف وبيغيّر كل شي، متلك.',
};
interface PersonFieldsProps {
  form: PersonForm;
  onChange: (change: Partial<PersonForm>) => void;
  wrong: Wrong;
  withPin?: boolean;
  /** One's own password is changed with the old one, in the account */
  self?: boolean;
  was?: User;
}
export function PersonFields({ form, onChange, wrong, withPin, self, was }: PersonFieldsProps) {
  const needsPhone = form.role !== 'cashier';
  return (
    <>
      <Field
        label="الاسم"
        maxLength={80}
        focusHere
        value={form.name}
        onChange={(name) => onChange({ name })}
        error={wrong.name}
      />
      <div className="own-stack">
        <p className="own-ask">شو بيعمل؟</p>
        <Chips
          label="شو بيعمل"
          look="equal"
          options={CHOICES}
          value={form.role}
          onChange={(role) => onChange({ role })}
        />
        <p className="mh-meta">{MAY[form.role]}</p>
      </div>
      {needsPhone && (
        <Field
          label="رقم التلفون"
          type="tel"
          value={form.phone}
          onChange={(typed) => onChange({ phone: typed })}
          error={wrong.phone}
        />
      )}
      {needsPhone && !self && (
        <Field
          label="كلمة السر"
          hint={
            signsIn(was) ? 'تركها فاضية لتضل متل ما هي' : 'فيها وبرقم التلفون بيفوت لهون. 8 أحرف أو أكتر.'
          }
          autoComplete="new-password"
          value={form.password}
          onChange={(password) => onChange({ password })}
          error={wrong.password}
        />
      )}
      {withPin && (
        <PinField value={form.pin} onChange={(pin) => onChange({ pin })} checked={wrong.pin !== undefined} />
      )}
    </>
  );
}
