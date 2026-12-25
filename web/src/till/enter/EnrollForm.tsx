import { useState, type FormEvent } from 'react';
import { Button, Field, Icon } from '../../ui/index.ts';
import { CameraDialog } from '../scan/CameraDialog.tsx';
import { canScan } from '../scan/camera.ts';
import type { Enrolling } from './useEnroll.ts';

/** Paste the code, or show it to the camera. */
export function EnrollForm({ enrolling, onDone }: { enrolling: Enrolling; onDone?: () => void }) {
  const [text, setText] = useState(enrolling.code);
  const [camera, setCamera] = useState(false);
  const { busy, problem } = enrolling;
  const send = async (code: string) => {
    setText(code);
    if (await enrolling.enroll(code)) onDone?.();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!busy) void send(text);
  };
  return (
    <form className="enroll__form" onSubmit={submit}>
      <Field
        label="رمز الجهاز"
        dir="ltr"
        value={text}
        onChange={setText}
        error={problem ?? undefined}
        spellCheck={false}
        autoCapitalize="none"
        big
      />
      <Button kind="main" type="submit" wide disabled={busy || !text.trim()}>
        {busy ? 'عم نربطه…' : 'اربط الجهاز'}
      </Button>
      {canScan() && (
        <Button wide onClick={() => setCamera(true)}>
          <Icon name="camera" />
          صوّر الرمز
        </Button>
      )}
      {camera && (
        <CameraDialog
          title="صوّر الرمز"
          formats={['qr_code']}
          onCode={(code) => {
            setCamera(false);
            void send(code);
          }}
          onClose={() => setCamera(false)}
        />
      )}
    </form>
  );
}
