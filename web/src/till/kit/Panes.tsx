import type { ReactNode } from 'react';
import { Button } from '../../ui/index.ts';
import './kit.css';

export interface PanesProps {
  /** Over the list and never scrolled away: a search, a total */
  top?: ReactNode;
  list: ReactNode;
  /** What is chosen in the list */
  side: ReactNode;
  sideName: string;
  /** On a phone there is room for one of the two: true shows the side, with a way back */
  open: boolean;
  onBack: () => void;
}
/** A list and what is chosen in it: next to each other, or one after the other on a phone. */
export function Panes({ top, list, side, sideName, open, onBack }: PanesProps) {
  return (
    <div className="panes" data-open={open}>
      <div className="panes__main">
        {top}
        <div className="panes__list">{list}</div>
      </div>
      <section className="panes__side" aria-label={sideName}>
        <Button small className="panes__back" onClick={onBack}>
          رجوع
        </Button>
        {side}
      </section>
    </div>
  );
}
