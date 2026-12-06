import { useStore } from '../lib/store';

// Links from Android notifications: celestial://ring opens the ring screen,
// celestial://item?id=… (tapping a reminder notification) opens that reminder in the editor.
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string {
  try {
    if (/(^|\/)ring(\?|$|\/)/.test(path)) return '/ring';
    const item = /item\?id=([^&#]+)/.exec(path);
    if (item) {
      const id = decodeURIComponent(item[1]);
      // Saved data loads synchronously, so a deleted reminder can be spotted here: open Home instead.
      const exists = useStore.getState().items.some((i) => i.id === id);
      return exists ? `/edit?id=${encodeURIComponent(id)}` : '/';
    }
    return path;
  } catch {
    return '/';
  }
}
