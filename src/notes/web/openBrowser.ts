import { router } from 'expo-router';

import { MAX_TABS, useBrowser } from '../../browser/store';
import { useUi } from '../../lib/store';

/**
 * Opens a web page in Celestial's browser. `noteId` and `anchor`: the note it was opened from and
 * where in it its quotes go (`lb:<address>` under a link box, `link:<address>` under the line with
 * the link); `hl`: a highlight to scroll to (a quote's source line).
 */
export function openBrowser(o: { url: string; from?: string; noteId?: string; anchor?: string | null; hl?: string }) {
  if (!/^https?:\/\//i.test(o.url)) return;
  // Each page opens in a new tab of the group in use (Safari's way); a full group says so.
  const tab = useBrowser.getState().openTab(o.url);
  if (!tab) {
    groupFull();
    return;
  }
  router.push({
    pathname: '/browse',
    params: {
      tab,
      from: o.from ?? 'Back',
      ...(o.noteId ? { note: o.noteId } : {}),
      ...(o.anchor ? { anchor: o.anchor } : {}),
      ...(o.hl ? { hl: o.hl } : {}),
    },
  });
}

const groupFull = () =>
  useUi.getState().showToast(`This tab group has ${MAX_TABS} tabs. Close some, or start a new group.`, undefined, 'tab');

/**
 * Opens a page in a new tab shown inside the Browser tab itself (from its start page or address box);
 * pages opened from anywhere else open on top with openBrowser.
 */
export function openInBrowserTab(url: string): boolean {
  if (!/^https?:\/\//i.test(url)) return false;
  const tab = useBrowser.getState().openTab(url);
  if (!tab) {
    groupFull();
    return false;
  }
  useBrowser.getState().setBrowserPage(tab);
  return true;
}

/** A quote's source line for a web highlight: `web:<highlight id>:<address>` (the address encoded). */
export const webSource = (id: string, url: string) => `web:${id}:${encodeURIComponent(url)}`;

export function parseWebSource(src: string): { id: string; url: string } | null {
  const m = /^web:([^:]+):(.+)$/.exec(src);
  if (!m) return null;
  try {
    return { id: m[1], url: decodeURIComponent(m[2]) };
  } catch {
    return null;
  }
}
