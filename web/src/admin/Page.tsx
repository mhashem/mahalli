import type { ReactNode } from 'react';

export function Page({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }) {
  return (
    <main className="adm-page">
      <div className="adm-head">
        <h1>{title}</h1>
        {side}
      </div>
      {children}
    </main>
  );
}
