/** What the admin routes of `docs/api.md` answer. */
export type Status = 'trial' | 'active' | 'late';
export type Reason = 'offline' | 'unsent' | 'late';

export interface Me {
  id: string;
  name: string;
}
export interface Subscription {
  status: Status;
  until: number;
  plan?: { id: string; name: string } | null;
  discount?: { pct: number; until: number } | null;
  /** Not there without a plan */
  monthlyCents?: number | null;
}
export interface Account {
  id: string;
  name: string;
  phone: string | null;
  active: boolean;
  branches: number;
  users: number;
  lastSeenAt: number | null;
  pending: number;
  attention: Reason[];
  subscription: Subscription;
}
export interface Device {
  id: string;
  name: string;
  number: number;
  lastSeenAt: number | null;
  pending: number;
  version: string | null;
  revoked: boolean;
}
export interface Branch {
  id: string;
  name: string;
  area: string;
  active: boolean;
  devices: Device[];
}
export interface Detail extends Account {
  branchList: Branch[];
}
export interface Payment {
  id: string;
  amountCents: number;
  months: number;
  note: string;
  at: number;
  paidUntil: number;
  by: string;
}
export interface Plan {
  id: string;
  name: string;
  baseCents: number;
  perBranchCents: number;
  perUserCents: number;
  active: boolean;
}
export interface Offer {
  used: number;
  limit: number;
  discountPct: number;
  months: number;
}
export interface Overview {
  accounts: number;
  branches: number;
  devices: number;
  devicesOnline: number;
  trials: number;
  late: number;
  attention: number;
  monthlyCents: number;
}
export interface AuditRow {
  id: number;
  at: number;
  action: string;
  account: { id: string; name: string } | null;
  /** Null: a command on the server */
  by: { name: string; admin: boolean } | null;
  /** Only of what admins changed */
  details: Record<string, unknown> | null;
}
