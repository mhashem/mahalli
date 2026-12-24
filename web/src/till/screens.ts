import { lazy, type ComponentType } from 'react';
import type { Role } from '../domain/events.ts';
import type { IconName } from '../ui/index.ts';
import { Sell } from './sell/Sell.tsx';

export type ScreenId =
  'sell' | 'invoices' | 'stock' | 'debts' | 'expenses' | 'drawer' | 'reports' | 'settings';
export interface Screen {
  /** Also its address: `/stock`. `sell` is `/`. */
  id: ScreenId;
  name: string;
  icon: IconName;
  who: readonly Role[];
  /** Takes nothing: it asks `useTill()`. Until there is one the screen is not in the navigation. */
  show?: ComponentType;
}

const loads: (() => Promise<unknown>)[] = [];
/** A screen that comes after the first one is there, so that selling starts sooner. */
function later(load: () => Promise<{ default: ComponentType }>): ComponentType {
  loads.push(load);
  return lazy(load);
}
/**
 * Brings the code of every screen into memory while the person types the PIN. On the very first visit no service
 * worker stands in for the network yet, and the internet may go before the first look at the drawer.
 */
export const loadScreens = (): void => loads.forEach((load) => void load().catch(() => {}));

const ALL: readonly Role[] = ['owner', 'manager', 'cashier'];
const BOSS: readonly Role[] = ['owner', 'manager'];

/**
 * Every screen of the till, in the order of the navigation. To add one, give its line a `show`:
 * `show: later(() => import('./stock/Stock.tsx'))`. The frame, the lock and the way there are done.
 */
export const SCREENS: readonly Screen[] = [
  { id: 'sell', name: 'بيع', icon: 'sell', who: ALL, show: Sell },
  {
    id: 'invoices',
    name: 'فواتير',
    icon: 'invoices',
    who: ALL,
    show: later(() => import('./invoices/Invoices.tsx')),
  },
  { id: 'stock', name: 'بضاعة', icon: 'stock', who: BOSS, show: later(() => import('./stock/Stock.tsx')) },
  { id: 'debts', name: 'الدفتر', icon: 'debts', who: ALL, show: later(() => import('./debts/Debts.tsx')) },
  {
    id: 'expenses',
    name: 'مصاريف',
    icon: 'expenses',
    who: BOSS,
    show: later(() => import('./expenses/Expenses.tsx')),
  },
  {
    id: 'drawer',
    name: 'الصندوق',
    icon: 'drawer',
    who: ALL,
    show: later(() => import('./drawer/Drawer.tsx')),
  },
  {
    id: 'reports',
    name: 'تقارير',
    icon: 'reports',
    who: BOSS,
    show: later(() => import('./reports/Reports.tsx')),
  },
  {
    id: 'settings',
    name: 'إعدادات',
    icon: 'settings',
    who: BOSS,
    show: later(() => import('./settings/Settings.tsx')),
  },
];

export type Shown = Screen & { show: ComponentType };
export const screensOf = (role: Role, all: readonly Screen[] = SCREENS): Shown[] =>
  all.filter((s): s is Shown => s.show !== undefined && s.who.includes(role));

/** The bottom of a phone has room for five. With more, these stay and the rest go behind «المزيد». */
const STAY: readonly ScreenId[] = ['sell', 'stock', 'debts', 'reports'];
const BEHIND: readonly ScreenId[] = ['invoices', 'drawer', 'expenses', 'settings'];
export const stayOnPhone = (shown: readonly Screen[]): readonly ScreenId[] | undefined =>
  shown.length > 5 ? STAY : undefined;
/** What is behind «المزيد», in the order of its page. */
export const behindMore = (shown: readonly Shown[]): Shown[] =>
  stayOnPhone(shown) ? BEHIND.flatMap((id) => shown.filter((s) => s.id === id)) : [];

export const pathOf = (id: ScreenId | 'more'): string => (id === 'sell' ? '/' : `/${id}`);
