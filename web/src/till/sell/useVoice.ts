import { useState } from 'react';

interface Listener extends EventTarget {
  lang: string;
  start: () => void;
  abort: () => void;
}
interface Heard extends Event {
  results: { transcript: string }[][];
}
type ListenerClass = new () => Listener;
const listener = (): ListenerClass | undefined => {
  const all = globalThis as { SpeechRecognition?: ListenerClass; webkitSpeechRecognition?: ListenerClass };
  return all.SpeechRecognition ?? all.webkitSpeechRecognition;
};

export interface Voice {
  listening: boolean;
  toggle: () => void;
}
/** Null when the browser cannot hear. It needs the internet, which `onProblem` says. */
export function useVoice(onHeard: (text: string) => void, onProblem: (text: string) => void): Voice | null {
  const [running, setRunning] = useState<Listener | null>(null);
  const Hear = listener();
  if (!Hear) return null;
  const toggle = () => {
    if (running) return running.abort();
    const ear = new Hear();
    ear.lang = 'ar-LB';
    ear.addEventListener('result', (e) => {
      const said = (e as Heard).results[0]?.[0]?.transcript ?? '';
      onHeard(said.replace(/[.؟?!،]+$/, ''));
    });
    ear.addEventListener('error', (e) => {
      if ((e as Event & { error: string }).error !== 'aborted')
        onProblem('ما سمعتك. الصوت بدو إنترنت ومايك. اكتب اسم الغرض.');
    });
    ear.addEventListener('end', () => setRunning(null));
    ear.start();
    setRunning(ear);
  };
  return { listening: running !== null, toggle };
}
