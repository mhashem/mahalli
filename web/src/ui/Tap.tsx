import type { ButtonHTMLAttributes, Touch, TouchEvent } from 'react';

const inside = (box: DOMRect, t: Touch) =>
  t.clientX >= box.left && t.clientX <= box.right && t.clientY >= box.top && t.clientY <= box.bottom;

interface TapProps extends Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'disabled'> {
  onTap: () => void;
  /** Does nothing, but keeps the focus, which a `disabled` button would lose */
  off?: boolean;
}
/**
 * A button for fast hands. A browser gives no `click` to fingers that overlap, so a finger counts when it is lifted.
 * `click` is left for the mouse, the keyboard and screen readers.
 */
export function Tap({ onTap, off, ...rest }: TapProps) {
  const act = () => {
    if (!off) onTap();
  };
  const lifted = (e: TouchEvent<HTMLButtonElement>) => {
    if (!e.cancelable) return; // the finger was scrolling
    // no `click` after this one: it would count twice, or press what is under the finger on the next screen
    e.preventDefault();
    const button = e.currentTarget;
    const box = button.getBoundingClientRect();
    if (!Array.from(e.changedTouches).some((t) => inside(box, t))) return;
    button.focus({ preventScroll: true, focusVisible: false } as FocusOptions);
    act();
  };
  return (
    <button type="button" aria-disabled={off || undefined} onTouchEnd={lifted} onClick={act} {...rest} />
  );
}
