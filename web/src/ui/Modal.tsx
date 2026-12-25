import { useEffectEvent, useId, useLayoutEffect, useRef, type ReactNode } from 'react';
import { Button } from './Button.tsx';
import { useBack } from './useBack.ts';

export interface ModalProps {
  title: string;
  /** Escape, Back, «رجوع» or a tap outside. Take the component away then. */
  onClose: () => void;
  children: ReactNode;
}

/**
 * The browser's own dialog: it keeps the focus inside and gives it back.
 * There is no `open`: it is open while it is on the page.
 */
function Modal({ look, title, onClose, children }: ModalProps & { look: 'sheet' | 'dialog' }) {
  const box = useRef<HTMLDialogElement>(null);
  const id = useId();
  const leave = useEffectEvent(onClose);
  useBack(true, onClose);
  useLayoutEffect(() => {
    const dialog = box.current;
    if (!dialog) return;
    const stop = new AbortController();
    const on = (type: string, act: (e: Event) => void) =>
      dialog.addEventListener(type, (e) => e.target === dialog && act(e), stop);
    let pressed = false;
    dialog.addEventListener('pointerdown', (e) => (pressed = e.target === dialog), stop);
    // its body covers it, so only a tap outside hits the dialog itself; a drag that began inside does not count
    on('click', () => pressed && leave());
    on('cancel', (e) => {
      e.preventDefault();
      leave();
    });
    // a second Escape closes it without asking
    on('close', () => !dialog.open && leave());
    dialog.showModal();
    // by itself it would start on its scrolling body, whose ring nobody sees
    if (!dialog.querySelector('[autofocus]')) dialog.querySelector('button')?.focus();
    return () => {
      stop.abort();
      // closing before it leaves the page is what gives the focus back to the button that opened it
      dialog.close();
    };
  }, []);
  return (
    <dialog ref={box} className={`mh-modal mh-${look}`} aria-labelledby={id}>
      <div className="mh-modal__body">
        <div className="mh-modal__head">
          <h2 id={id} className="mh-section">
            {title}
          </h2>
          <Button small onClick={onClose}>
            رجوع
          </Button>
        </div>
        {children}
      </div>
    </dialog>
  );
}

/** From the bottom of a phone, or at the left of a big screen. For a form or a list. */
export const Sheet = (props: ModalProps) => <Modal look="sheet" {...props} />;

/** In the middle, for a short answer or a code. Never «متأكد؟»: do it, and offer to take it back. */
export const Dialog = (props: ModalProps) => <Modal look="dialog" {...props} />;
