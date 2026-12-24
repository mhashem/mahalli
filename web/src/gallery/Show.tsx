import type { ReactNode } from 'react';

interface ShowProps {
  /** The name it is exported by from `src/ui` */
  name: string;
  /** When to use it */
  says: string;
  wide?: boolean;
  children: ReactNode;
}
/** One component in every state. The tests check that none is missing. */
export function Show({ name, says, wide, children }: ShowProps) {
  return (
    <article data-show={name} className={wide ? 'show show--wide' : 'show'}>
      <h3 dir="ltr">{name}</h3>
      <p className="mh-meta">{says}</p>
      {children}
    </article>
  );
}

export function Chapter({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="chapter">
      <h2>{title}</h2>
      <div className="chapter__shows">{children}</div>
    </section>
  );
}
