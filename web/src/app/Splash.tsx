import type { ReactNode } from 'react';
import { Logo } from '../ui/index.ts';
import './app.css';

/** The logo on the shop's colour, as the installed app shows while it starts. */
export function Splash({ children }: { children?: ReactNode }) {
  return (
    <div className="app-splash">
      <Logo size={112} />
      {children}
    </div>
  );
}
