import { useLayoutEffect, type RefObject } from 'react';

/**
 * Focus from the start, on a page and in a `Sheet`. The attribute is for the sheet: what is in it appears before it
 * opens, when nothing in it can take the focus yet, and `showModal` then looks for the attribute.
 */
export function useAutoFocus(ref: RefObject<HTMLElement | null>, on = false): void {
  useLayoutEffect(() => {
    if (!on) return;
    ref.current?.setAttribute('autofocus', '');
    ref.current?.focus();
  }, [ref, on]);
}
