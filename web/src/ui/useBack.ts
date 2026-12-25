import { useEffectEvent, useLayoutEffect } from 'react';
import { flushSync } from 'react-dom';

/**
 * What is open, the last one on top. Each has one entry of its own in the browser's history, so Back takes that entry
 * and not the page. `history.state.open` says how many were open at an entry.
 */
const open: { close: () => void }[] = [];
/** The address while the history goes back because something was closed with a button; null when it stands still. */
let going: string | null = null;

const entries = (): number => (history.state as { open?: number } | null)?.open ?? 0;

/** Makes the entries as many as the things that are open. */
function settle(): void {
  if (going !== null) return; // `heard` settles again when it arrives
  const extra = entries() - open.length;
  for (let n = entries(); n < open.length; n++) history.pushState({ open: n + 1 }, '');
  if (extra <= 0) return;
  going = location.href;
  history.go(-extra);
}

function heard(e: PopStateEvent): void {
  if (!e.isTrusted) {
    // `go` of the router: another address, and no step in the history
    if (going !== null) going = location.href;
    return;
  }
  if (going !== null) {
    history.replaceState(history.state, '', going);
    going = null;
  } else {
    // at once, so that `settle` counts what is really still open
    const closing = open.slice(entries()).toReversed();
    flushSync(() => closing.forEach((one) => one.close()));
  }
  settle(); // Forward finds nothing open for its entry and is sent back
}

/**
 * The Back button or gesture calls `onBack` while this is `on` and nothing newer is. Closing it in any other way needs
 * nothing: its entry goes too, and Forward does not open it again.
 */
export function useBack(on: boolean, onBack: () => void): void {
  const close = useEffectEvent(onBack);
  useLayoutEffect(() => {
    // before the router hears it; the same listener twice is one
    addEventListener('popstate', heard, true);
    if (!on) return;
    const one = { close: () => close() };
    open.push(one);
    queueMicrotask(settle); // one thing may take the place of another in the same moment
    return () => {
      open.splice(open.indexOf(one), 1);
      queueMicrotask(settle);
    };
  }, [on]);
}
