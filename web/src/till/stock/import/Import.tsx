import { useMemo, useRef, useState, type ClipboardEvent } from 'react';
import { useTill } from '../../../app/useTill.ts';
import { Button, Card, TextArea } from '../../../ui/index.ts';
import { useGoods } from '../useGoods.ts';
import { assign } from './columns.ts';
import { decode } from './decode.ts';
import { plan, toBodies } from './plan.ts';
import { Preview } from './Preview.tsx';
import { understand } from './sheet.ts';
import './import.css';

const WORKBOOK = 'هيدا ملف Excel. افتحه، انسخ الخانات ولزّقها هون.';

/** The file's text, or what to do instead. */
function FileButton({ onText, onProblem }: { onText: (t: string) => void; onProblem: (p: string) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const read = async (file?: File) => {
    if (!file) return;
    try {
      const text = decode(new Uint8Array(await file.arrayBuffer()));
      if (text === null) onProblem(WORKBOOK);
      else onText(text);
    } catch {
      onProblem('ما قدرنا نفتح الملف. جرّب مرة تانية.');
    }
    if (input.current) input.current.value = ''; // so the same file can be chosen again
  };
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        accept=".csv,.txt,.tsv,.xlsx,.xls,text/csv,text/plain"
        onChange={(e) => void read(e.target.files?.[0])}
      />
      <Button wide onClick={() => input.current?.click()}>
        أو اختار ملف
      </Button>
    </>
  );
}

function Ask({ onText, onClose }: { onText: (text: string) => void; onClose: () => void }) {
  const [text, setText] = useState('');
  const [problem, setProblem] = useState<string>();
  const paste = (e: ClipboardEvent<HTMLTextAreaElement>) => {
    const pasted = e.clipboardData.getData('text/plain');
    if (text || !pasted.trim()) return;
    e.preventDefault();
    onText(pasted); // nothing more to ask: what was understood comes at once
  };
  return (
    <div className="cards">
      <Card
        title="جيب بضاعتك من Excel"
        side={
          <Button small onClick={onClose}>
            رجوع
          </Button>
        }
      >
        <p>نقّي الخانات بـ Excel، انسخها، ولزّقها هون. منفرجيك شو فهمنا قبل ما ينحفظ شي.</p>
        <TextArea label="لزّق هون" value={text} onChange={setText} onPaste={paste} />
        <p role="alert" className="import__problem">
          {problem}
        </p>
        <Button kind="action" className="save" wide disabled={!text.trim()} onClick={() => onText(text)}>
          شوف شو فهمنا
        </Button>
        <FileButton onText={onText} onProblem={setProblem} />
      </Card>
    </div>
  );
}

function Understood({ text, onAgain, onClose }: { text: string; onAgain: () => void; onClose: () => void }) {
  const { state, newest } = useTill();
  const save = useGoods();
  const [saving, setSaving] = useState(false);
  const sheet = useMemo(() => understand(text), [text]);
  const { rows } = sheet;
  const [understood, setUnderstood] = useState(sheet.guess);
  const { items, rate } = state;
  const shown = useMemo(() => plan(rows, understood, items, rate), [rows, understood, items, rate]);
  const write = async () => {
    setSaving(true);
    // what the shop has may have changed since this was drawn
    const now = newest();
    const { ready } = plan(rows, understood, now.items, now.rate);
    const count = ready.filter((r) => r.kind !== 'same').length;
    const saved = await save(
      toBodies(ready, now.items, () => crypto.randomUUID()),
      `انحفظ ${count} غرض`,
    );
    setSaving(false);
    if (saved) onClose();
  };
  return (
    <Preview
      rows={rows}
      guess={understood}
      plan={shown}
      saving={saving}
      onColumn={(at, to) => setUnderstood((g) => ({ ...g, columns: assign(g.columns, at, to) }))}
      onSave={() => void write()}
      onAgain={onAgain}
    />
  );
}

/** Many goods at once, out of whatever list a shop has. Nothing is written before the person saw it. */
export function Import({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState<string | null>(null);
  return text === null ? (
    <Ask onText={setText} onClose={onClose} />
  ) : (
    <Understood text={text} onAgain={() => setText(null)} onClose={onClose} />
  );
}
