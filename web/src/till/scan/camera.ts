import { useEffect, useEffectEvent, useRef, useState, type RefObject } from 'react';

type Format = 'qr_code' | 'ean_13' | 'ean_8' | 'upc_a' | 'upc_e' | 'code_128' | 'code_39' | 'itf';
export type Formats = readonly Format[];
/** What is printed on goods, and on our own receipts. */
export const GOODS: Formats = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'itf'];

interface Detector {
  detect: (from: HTMLVideoElement) => Promise<{ rawValue: string }[]>;
}
type DetectorClass = new (options: { formats: string[] }) => Detector;
const detector = () => (globalThis as { BarcodeDetector?: DetectorClass }).BarcodeDetector;

/** Browsers without a reader of codes get the box to type in instead. */
export const canScan = (): boolean => detector() !== undefined && navigator.mediaDevices !== undefined;

const PAUSE = 120;

/** Looks through the back camera until it reads a code. */
async function look(video: HTMLVideoElement, formats: Formats, stop: AbortSignal): Promise<string> {
  const Reader = detector();
  if (!Reader) throw new Error('no reader');
  const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
  const off = () => stream.getTracks().forEach((t) => t.stop());
  if (stop.aborted) off();
  stop.addEventListener('abort', off);
  video.srcObject = stream;
  await video.play();
  const reader = new Reader({ formats: [...formats] });
  while (!stop.aborted) {
    const found = (await reader.detect(video))[0]?.rawValue;
    if (found) return found;
    await new Promise((next) => setTimeout(next, PAUSE));
  }
  throw new Error('stopped');
}

export function useCamera(
  formats: Formats,
  onCode: (code: string) => void,
): { video: RefObject<HTMLVideoElement | null>; failed: boolean } {
  const video = useRef<HTMLVideoElement>(null);
  const [failed, setFailed] = useState(false);
  const found = useEffectEvent(onCode);
  const wanted = useEffectEvent(() => formats);
  useEffect(() => {
    const stop = new AbortController();
    if (video.current)
      look(video.current, wanted(), stop.signal).then(
        (code) => {
          if (!stop.signal.aborted) found(code);
        },
        () => {
          if (!stop.signal.aborted) setFailed(true);
        },
      );
    return () => stop.abort();
  }, []);
  return { video, failed };
}
