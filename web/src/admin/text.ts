import { usd } from '../domain/money.ts';
import { ago, counted, date, daysUntil, WORDS } from '../domain/words.ts';
import type { Account, AuditRow, Device, Plan, Reason, Subscription } from './types.ts';

/** «تجربة، باقي 14 يوم» */
export function standing({ status, until }: Subscription): string {
  const days = daysUntil(until);
  if (status === 'late') return days < 0 ? `متأخر ${counted(-days, WORDS.day)}` : 'خلص اليوم';
  const left = `باقي ${counted(Math.max(1, days), WORDS.day)}`;
  return status === 'trial' ? `تجربة، ${left}` : left;
}

export const monthly = ({ monthlyCents }: Subscription): string =>
  typeof monthlyCents === 'number' ? usd(monthlyCents) : 'بلا خطة';

export function discount({ discount: d }: Subscription): string {
  return d && d.until > Date.now() ? `${d.pct}% لحد ${date(d.until)}` : 'ما في';
}

/** The colour of what needs us */
export const bad = (account: Account, reason: Reason): string | undefined =>
  account.attention.includes(reason) ? 'mh-danger' : undefined;

export const seen = (at: number | null): string => (at === null ? 'ولا مرة' : ago(at));

/** A Lebanese number as people read it out; any other as it is. */
export const phone = (e164: string | null): string =>
  e164
    ?.replace(/^\+961(\d)(\d{3})(\d{3})$/, '0$1 $2 $3')
    .replace(/^\+961(\d\d)(\d{3})(\d{3})$/, '$1 $2 $3') ?? '';

const waiting = (n: number) => (n > 0 ? `${n} ناطرين يوصلوا` : '');
export const deviceLine = (d: Device): string =>
  d.revoked
    ? 'موقّف'
    : [seen(d.lastSeenAt), d.version && `نسخة ${d.version}`, waiting(d.pending)].filter(Boolean).join(' · ');

const DAY = 24 * 60 * 60 * 1000;
/** Why an account needs us, as a sentence for each reason. */
export function why(account: Account): string {
  const { attention, lastSeenAt, pending, subscription } = account;
  const quiet = lastSeenAt !== null && Date.now() - lastSeenAt < DAY;
  const said = {
    offline: quiet ? 'عنده جهاز ما اتصل من مبارح' : `آخر اتصال: ${seen(lastSeenAt)}`,
    unsent: `${pending} عملية محفوظة عنده وناطرة`,
    late: `${standing(subscription)}، والبيع عنده بيضل ماشي`,
  };
  return attention.map((reason) => said[reason]).join('. ');
}

const TITLES: Record<string, string> = {
  account_opened: 'حساب جديد',
  account_changed: 'تغيير بالحساب',
  branch_added: 'فرع جديد',
  branch_changed: 'تغيير بفرع',
  user_added: 'شخص جديد',
  user_changed: 'تغيير بشخص',
  password_changed: 'كلمة سر جديدة',
  device_enrolled: 'جهاز جديد',
  device_revoked: 'توقيف جهاز',
  admin_added: 'حدا جديد بالإدارة',
  plan_added: 'خطة جديدة',
  plan_changed: 'تغيير بخطة',
  offer_changed: 'تغيير عرض البداية',
  subscription_changed: 'تغيير اشتراك',
  payment_added: 'دفعة',
};
export const auditTitle = ({ action }: AuditRow): string => TITLES[action] ?? action;

/** What changed, a piece for each field that is there. `null` in the details means it stayed as it was. */
const FIELDS: Record<string, (value: string, plans: readonly Plan[]) => string> = {
  name: (v) => v,
  planId: (v, plans) => `الخطة: ${plans.find((p) => p.id === v)?.name ?? 'غيرها'}`,
  baseCents: (v) => `ثابت ${usd(Number(v))}`,
  perBranchCents: (v) => `عن كل فرع ${usd(Number(v))}`,
  perUserCents: (v) => `عن كل شخص ${usd(Number(v))}`,
  amountCents: (v) => usd(Number(v)),
  limit: (v) => `لـ ${v} محل`,
  discountPct: (v) => (v === '0' ? 'بلا حسم' : `الحسم: ${v}%`),
  discountUntil: (v) => `لحد ${date(Number(v))}`,
  months: (v) => `عن ${counted(Number(v), WORDS.month)}`,
  active: (v) => (v === 'true' ? 'رجع يشتغل' : 'توقّف'),
  offer: (v) => (v === 'true' ? 'بعرض البداية' : ''),
};
/** These belong to the piece before them: «50% لحد 9/4/2026» */
const GOES_ON = new Set(['discountUntil', 'months']);
export function auditDetails({ details }: AuditRow, plans: readonly Plan[]): string {
  const there = Object.entries(FIELDS).filter(([name]) => (details?.[name] ?? null) !== null);
  const say = there.map(
    ([name, words]) => (GOES_ON.has(name) ? ' ' : '، ') + words(String(details?.[name]), plans),
  );
  return say.join('').replace(/^[، ]+|[، ]+$/g, '');
}
export const auditBy = ({ by }: AuditRow): string =>
  by ? (by.admin ? `${by.name} من الإدارة` : by.name) : 'من السيرفر';
