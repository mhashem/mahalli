import { Card, Logo } from '../../ui/index.ts';
import { EnrollForm } from './EnrollForm.tsx';
import type { Enrolling } from './useEnroll.ts';

/** The first thing a new device shows. */
export function Enroll({ enrolling }: { enrolling: Enrolling }) {
  return (
    <main className="enroll">
      <Logo size={112} />
      <div className="enroll__text">
        <h1>أهلا وسهلا بمحلّي</h1>
        <p>من صفحة صاحب المحل، زيد جهاز. بيطلعلك رمز: صوّره أو انسخه لهون.</p>
      </div>
      <Card>
        <EnrollForm enrolling={enrolling} />
      </Card>
    </main>
  );
}
