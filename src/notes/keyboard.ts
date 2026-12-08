import { useEffect, useRef, useState } from 'react';
import { Keyboard, Platform, type HostInstance } from 'react-native';

import { appStorage } from '../lib/storage';

const KEY = 'notes.keyboardHeight';
const FALLBACK = 280;

/** The last keyboard height seen, so the Format panel can take exactly its place. */
export function lastKeyboardHeight(): number {
  const raw = appStorage.getItem(KEY);
  const n = typeof raw === 'string' ? Number(raw) : NaN;
  return Number.isFinite(n) && n > 120 ? n : FALLBACK;
}

/**
 * How much of a full-screen view the keyboard covers. Android lays the page out under the keyboard,
 * so the screen pads itself by this much (the same way as the Stage 2 editor test that worked).
 */
export function useKeyboardOverlap() {
  const box = useRef<HostInstance | null>(null);
  const [overlap, setOverlap] = useState(0);
  useEffect(() => {
    if (Platform.OS === 'web') return;
    const shown = Keyboard.addListener('keyboardDidShow', (e) => {
      box.current?.measureInWindow((_x, y, _w, h) => {
        const next = Math.max(0, Math.round(y + h - e.endCoordinates.screenY));
        setOverlap(next);
        if (next > 120) appStorage.setItem(KEY, String(next));
      });
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => setOverlap(0));
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, []);
  return { box, overlap };
}
