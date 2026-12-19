import { useStore } from '../lib/store';
import { REVISION_ALARM, revisionTapPath } from '../notes/revisionReminders';

// Links from Android notifications: celestial://ring opens the ring screen,
// celestial://item?id=… (tapping a reminder notification) opens that reminder in the editor.
// Files opened with Celestial (content://…, from "Open with") are not pages: the share module
// takes them (src/notes/shareIn.ts), so the router ignores them (null) and stays where it is.
export function redirectSystemPath({ path }: { path: string; initial: boolean }): string | null {
  try {
    if (/^(content|file):/i.test(path)) return null;
    if (/(^|\/)ring(\?|$|\/)/.test(path)) return '/ring';
    const item = /item\?id=([^&#]+)/.exec(path);
    if (item) {
      const id = decodeURIComponent(item[1]);
      // The revision notification: the note when one is due, else the Revision page.
      if (id === REVISION_ALARM) return revisionTapPath();
      // Saved data loads synchronously, so a deleted reminder can be spotted here: open Home instead.
      const exists = useStore.getState().items.some((i) => i.id === id);
      return exists ? `/edit?id=${encodeURIComponent(id)}` : '/';
    }
    return path;
  } catch {
    return '/';
  }
}
