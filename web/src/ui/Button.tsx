import type { ButtonHTMLAttributes } from 'react';

export type ButtonKind =
  'plain' | 'main' | 'done' | 'action' | 'ok' | 'debt' | 'danger' | 'ink' | 'sun' | 'white' | 'link';

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  kind?: ButtonKind;
  small?: boolean;
  /** As wide as what holds it */
  wide?: boolean;
}

export function Button({ kind = 'plain', small, wide, className, ...rest }: ButtonProps) {
  const names = ['mh-btn', `mh-btn--${kind}`, small && 'mh-btn--small', wide && 'mh-btn--wide', className];
  return <button type="button" className={names.filter(Boolean).join(' ')} {...rest} />;
}
