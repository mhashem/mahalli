import { useSyncExternalStore } from 'react';

interface Offer extends Event {
  prompt: () => Promise<unknown>;
}
let offer: Offer | null = null;
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((f) => f());

/** The browser makes its offer once, soon after the page opened: `main.tsx` listens before any screen is there. */
export function listenForInstall(): void {
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // ours says it better, and at a better moment
    offer = e as Offer;
    changed();
  });
  addEventListener('appinstalled', () => {
    offer = null;
    changed();
  });
}

const APP = ['fullscreen', 'standalone'].map((mode) => `(display-mode: ${mode})`).join(', ');
const onApple = () => /iPhone|iPad|Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1;
/** Opened from the home screen, or already on the whole screen. */
export const isApp = (): boolean =>
  matchMedia(APP).matches || (navigator as { standalone?: boolean }).standalone === true;

export interface Install {
  /** Null when the browser does not offer it by itself: then a person does it from the browser's menu. */
  install: (() => Promise<void>) | null;
  /** Where to find it in that menu */
  how: string;
}
async function accept(): Promise<void> {
  const taken = offer;
  offer = null; // an offer works once
  await taken?.prompt();
  changed();
}
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => listeners.delete(f);
};
export function useInstall(): Install {
  const offered = useSyncExternalStore(subscribe, () => offer !== null);
  return {
    install: offered ? accept : null,
    how: onApple()
      ? 'كبوس زر المشاركة تحت، وبعدها «إضافة إلى الشاشة الرئيسية».'
      : 'افتح لايحة المتصفّح، واختار «تثبيت التطبيق».',
  };
}

export const canFillScreen = (): boolean => document.fullscreenEnabled && !isApp();
/** Only from a tap: a browser refuses it otherwise. */
export const fillScreen = (): void => void document.documentElement.requestFullscreen().catch(() => {});
