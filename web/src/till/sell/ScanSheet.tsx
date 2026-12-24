import { useState, type FormEvent } from 'react';
import { MAX_ID } from '../../domain/limits.ts';
import { Button, Field, Sheet } from '../../ui/index.ts';

/** For a device whose browser reads no codes from its camera. */
export function ScanSheet({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  const [code, setCode] = useState('');
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (code.trim()) onCode(code.trim());
  };
  return (
    <Sheet title="barcode" onClose={onClose}>
      <form className="new-item" onSubmit={submit}>
        <p>مرّر الغرض عالماسح، أو اكتب الأرقام اللي تحت الخطوط.</p>
        <Field
          label="الأرقام"
          dir="ltr"
          inputMode="numeric"
          value={code}
          onChange={setCode}
          maxLength={MAX_ID}
          big
          focusHere
        />
        <Button kind="main" type="submit" wide disabled={!code.trim()}>
          زيده
        </Button>
      </form>
    </Sheet>
  );
}
