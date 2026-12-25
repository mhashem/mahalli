import type { ReactNode } from 'react';
import { go } from '../app/router.tsx';
import { Button } from '../ui/index.ts';

interface PageProps {
  title: string;
  side?: ReactNode;
  /** The page before this one, for a page inside another */
  back?: string;
  children: ReactNode;
}
export function Page({ title, side, back, children }: PageProps) {
  return (
    <main className="own-page">
      <div className="own-head">
        <h1>{title}</h1>
        {side}
        {back && <Button onClick={() => go(back)}>رجوع</Button>}
      </div>
      {children}
    </main>
  );
}
