import type { Pay, Role } from '../domain/events.ts';
import type { Day } from '../domain/days.ts';
import type { Cash, Cents, Lira } from '../domain/money.ts';
import type { Status } from '../domain/subscription.ts';

/** What the api answers, as in docs/api.md. */
export interface Branch {
  id: string;
  name: string;
  area: string;
  active: boolean;
  timezone: string;
  devices: number;
  lastSeenAt: number | null;
}
export interface Me {
  user: { id: string; name: string; role: Role };
  account: { id: string; name: string };
  branches: Branch[];
  subscription: { status: Status; until: number };
}
export interface SummaryHour {
  /** By the clock of their first branch. Null: none */
  hour: number | null;
  waitingForMessage: boolean;
  ourPhone: string;
}
export interface User {
  id: string;
  name: string;
  role: Role;
  phone?: string;
  active: boolean;
  branchIds: string[];
  hasPin: boolean;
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
export interface Named {
  id: string;
  name: string | null;
}
export interface Summary {
  from: Day;
  to: Day;
  sales: Cents;
  profit: Cents;
  spent: Cents;
  /** Notes that went out of the drawer without being an expense */
  taken: Cash;
  count: number;
  average: Cents;
  days: { day: Day; sales: Cents }[];
  hours: { hour: number; sales: Cents }[];
  pay: { pay: Pay; sales: Cents }[];
  users: (Named & { sales: Cents })[];
  branches: { id: string; name: string; sales: Cents; count: number }[];
  top: { name: string; qty: number; sales: Cents }[];
  others: { qty: number; sales: Cents };
}
export interface Invoice {
  saleId: string;
  no: number;
  at: number;
  branch: { id: string; name: string };
  by: Named;
  pay: Pay;
  customer: string | null;
  total: Cents;
  discount: number;
  rate: Lira;
  refunded: boolean;
}
export type Kind = 'offline' | 'short_drawer' | 'low_stock' | 'debt';
export interface Look {
  kind: Kind;
  branchId: string;
  branchName: string;
  text: string;
}
export interface Attention {
  counts: Record<Kind, number>;
  items: Look[];
}
