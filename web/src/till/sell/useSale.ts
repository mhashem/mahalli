import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { useToast } from '../../app/ToastHost.tsx';
import { useTill } from '../../app/useTill.ts';
import type { Cash } from '../../domain/money.ts';
import type { State } from '../../domain/state.ts';
import * as flow from './flow.ts';
import type { Flow, SoldEvent, Step } from './flow.ts';

/** In the tab, so an invoice outlives a reload, another screen and the lock, and two tabs have one each. */
const key = (branchId: string) => `mahalli-invoice-${branchId}`;
function kept(branchId: string): Flow {
  try {
    const text = sessionStorage.getItem(key(branchId)) ?? '{}';
    return { ...flow.newFlow(), ...(JSON.parse(text) as Partial<Flow>) };
  } catch {
    return flow.newFlow();
  }
}
const words = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** True when the tap did something. */
type Tap = (act: (f: Flow) => Step) => boolean;
interface Kept {
  now: Flow;
  /** Two taps can come before the screen is drawn once: each must see what the other did. */
  latest: RefObject<Flow>;
  put: (next: Flow) => void;
  tap: Tap;
}
function useFlow(branchId: string, state: () => State): Kept {
  const say = useToast();
  const [now, setNow] = useState(() => flow.settled(state(), kept(branchId)));
  const latest = useRef(now);
  useEffect(() => sessionStorage.setItem(key(branchId), JSON.stringify(now)), [branchId, now]);
  const put = useCallback((next: Flow) => {
    latest.current = next;
    setNow(next);
  }, []);
  const tap = useCallback<Tap>(
    (act) => {
      const before = latest.current;
      const { flow: after, message } = act(before);
      if (after !== before) put(after);
      if (message) say(message);
      return after !== before;
    },
    [put, say],
  );
  return { now, latest, put, tap };
}

/** Everything a finger can do before the money is in. None of it waits for anything. */
function useTaps({ latest, put, tap }: Kept, state: () => State) {
  const say = useToast();
  return useMemo(
    () => ({
      add: (itemId: string, by = 1) => tap((f) => flow.add(state(), f, itemId, by)),
      discount: (percent: number) => tap((f) => flow.discount(state(), f, percent)),
      forCustomer: (id: string | null) => tap((f) => flow.forCustomer(f, id)),
      hold: () => {
        const before = latest.current;
        const { flow: after, message } = flow.hold(before);
        if (after !== before) put(after);
        if (message) say(message, after === before ? undefined : () => tap(flow.hold));
      },
      open: () => tap((f) => flow.show(f, true)),
      close: () => tap((f) => flow.show(f, false)),
      toPay: () => tap(flow.toPay),
      backToCart: () => tap(flow.backToCart),
      giveMore: (more: Partial<Cash>) => tap((f) => flow.giveMore(state(), f, more)),
      giveExact: () => tap((f) => flow.giveExact(state(), f)),
      /** All that was given, as typed. Answers with words when it cannot be. */
      give: (paid: Cash): string | undefined => {
        const { flow: after, message } = flow.give(state(), latest.current, paid);
        if (!message) put(after);
        return message;
      },
      next: () => tap((f) => ({ flow: flow.newFlow(f.held) })),
    }),
    [state, latest, put, tap, say],
  );
}

type How = Parameters<typeof flow.toSell>[2];
/** Writes the sale, and takes it back. */
function useBooks({ now, latest, put }: Kept) {
  const { newest, record, undo: takeBack, undoable } = useTill();
  const say = useToast();
  const writing = useRef(false);
  const finish = useCallback(
    async (how: How) => {
      // the second of two quick taps finds nothing left to pay
      if (writing.current || latest.current.step !== 'pay') return;
      const body = flow.toSell(newest(), latest.current, how);
      if (typeof body === 'string') return say(body);
      writing.current = true;
      try {
        const sold = (await record(body)) as SoldEvent;
        put(flow.finished(latest.current, sold).flow);
      } catch (e) {
        say(words(e)); // nothing was written, and the invoice is still here
      } finally {
        writing.current = false;
      }
    },
    [newest, latest, record, put, say],
  );
  const { done } = now;
  const undo = async () => {
    if (!done) return;
    try {
      if (!(await takeBack())) return say('صار في شي بعدها. رجّعها من الفواتير.');
      put(flow.reopened(latest.current, done).flow);
      say('رجعت البيعة. صلّحها وكمّل.');
    } catch (e) {
      say(words(e));
    }
  };
  const last = done !== null && undoable?.id === done.id;
  /** `undo` is null when something newer happened since */
  return { finish, undo: last ? undo : null };
}

/** The sale on this till, with everything one can do to it. */
export function useSale() {
  const { state, newest, device } = useTill();
  const keptFlow = useFlow(device?.branchId ?? '', newest);
  const taps = useTaps(keptFlow, newest);
  const books = useBooks(keptFlow);
  const { tap, now } = keptFlow;
  useEffect(() => {
    if (flow.stillSold(state, now).flow !== now) tap((f) => flow.stillSold(state, f));
  }, [tap, state, now]);
  return { flow: keptFlow.now, due: flow.due(state, keptFlow.now), ...taps, ...books };
}
export type Sale = ReturnType<typeof useSale>;
