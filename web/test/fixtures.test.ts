import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ShopEvent } from '../src/domain/events.ts';
import { change, covers, payOff, toLira, type Cash } from '../src/domain/money.ts';
import { apply, empty, fold, type State } from '../src/domain/state.ts';
import { monthly, status, type Discount, type Plan, type Status } from '../src/domain/subscription.ts';
import { histories, toFile, type History } from './histories.ts';

/** The server's tests read the same files: backend/crates/domain/tests/fixtures.rs. */
const text = (name: string) => readFileSync(new URL(`../../fixtures/${name}.json`, import.meta.url), 'utf8');
/** As the other side would read it: JSON has no -0. */
const asJson = (x: unknown): unknown => JSON.parse(JSON.stringify(x));

describe('states.json', () => {
  const cases = JSON.parse(text('states')) as { name: string; events: ShopEvent[]; state: State }[];
  it.each(cases)('$name', ({ events, state }) => expect(asJson(fold(events))).toEqual(state));
});

describe('histories.json', () => {
  const all = JSON.parse(text('histories')) as History[];
  const events = all.flatMap((h) => h.events);

  it('adds up to the state in the file', () => {
    for (const h of all) expect(asJson(fold(h.events)), `history ${h.seed}`).toEqual(h.state);
  });
  it('is what the generator writes today; if not, run `npm run fixtures`', () =>
    expect(toFile(histories()) === text('histories')).toBe(true));
  it('holds 200 histories with every event, undo, refund, repeats and an empty shelf', () => {
    expect(all).toHaveLength(200);
    expect(new Set(events.map((e) => e.type)).size).toBe(18);
    expect(all.some((h) => new Set(h.events.map((e) => e.id)).size < h.events.length)).toBe(true);
    expect(all.some((h) => h.state.sales.some((s) => s.refunded))).toBe(true);
    expect(all.some((h) => h.state.items.some((i) => (i.stock ?? 0) < 0))).toBe(true);
  });
  it('gives the same one event at a time, when nothing is undone or repeated', () => {
    const plain = all.map((h) => h.events.filter((e) => e.type !== 'undone'));
    for (const list of plain) {
      const once = [...new Map(list.map((e) => [e.id, e])).values()];
      expect(once.reduce(apply, empty())).toEqual(fold(once));
    }
  });
});

describe('money.json', () => {
  const cases = JSON.parse(text('money')) as {
    toLira: { cents: number; rate: number; lira: number }[];
    covers: { due: number; rate: number; paid: Cash; covers: boolean }[];
    change: { due: number; rate: number; paid: Cash; back: Cash }[];
    payOff: { due: number; rate: number; paid: Cash; amount: number; back: Cash }[];
  };
  it.each(cases.toLira)('$cents cents at $rate', (c) => expect(toLira(c.cents, c.rate)).toBe(c.lira));
  it.each(cases.covers)('$paid for $due', (c) => expect(covers(c.due, c.paid, c.rate)).toBe(c.covers));
  it.each(cases.change)('back from $paid for $due', (c) =>
    expect(change(c.due, c.paid, c.rate)).toEqual(c.back),
  );
  it.each(cases.payOff)('$paid off a debt of $due', (c) =>
    expect(payOff(c.due, c.paid, c.rate)).toEqual({ amount: c.amount, back: c.back }),
  );
});

describe('subscription.json', () => {
  const cases = JSON.parse(text('subscription')) as {
    monthly: {
      name: string;
      plan: Plan;
      branches: number;
      users: number;
      discount: Discount | null;
      now: number;
      cents: number;
    }[];
    status: { name: string; trialEnds: number; paidUntil: number | null; now: number; status: Status }[];
  };
  it.each(cases.monthly)('$name', (c) =>
    expect(monthly(c.plan, c.branches, c.users, c.discount, c.now)).toBe(c.cents),
  );
  it.each(cases.status)('$name', (c) => expect(status(c.trialEnds, c.paidUntil, c.now)).toBe(c.status));
});
