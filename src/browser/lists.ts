import { CARD_SWATCHES, tint } from '../notes/colors';
import { hostOf } from '../notes/linkMeta';
import { searchUrl } from '../ui/webSearchStore';
import { addressOf, samePage } from './address';
import type { WebPage, WebTab } from './store';

/** The tab before (-1) or after (1) this one, in the order they were opened; null at either end. */
export function neighbourTab(tabs: WebTab[], id: string, dir: 1 | -1): string | null {
  const i = tabs.findIndex((t) => t.id === id);
  return i < 0 ? null : (tabs[i + dir]?.id ?? null);
}

const wordsOf = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);
const hasAll = (p: { url: string; title: string }, words: string[]) => {
  const hay = `${p.title}\n${p.url}`.toLowerCase();
  return words.every((w) => hay.includes(w));
};

/** The tabs whose title or address has all the typed words (all of them when nothing is typed). */
export function findTabs(tabs: WebTab[], q: string): WebTab[] {
  const words = wordsOf(q);
  return words.length ? tabs.filter((t) => hasAll(t, words)) : tabs;
}

export type Suggestion = {
  key: string;
  kind: 'go' | 'search' | 'bookmark' | 'history';
  url: string;
  title: string;
  line: string;
};

/**
 * What the address box offers for what is typed: the address itself (or a Google search for the
 * words), then matching bookmarks and pages visited, each page once. Nothing typed: pages visited.
 */
export function suggestionsFor(q: string, bookmarks: WebPage[], history: WebPage[], max = 8): Suggestion[] {
  const typed = q.trim();
  const out: Suggestion[] = [];
  const seen: string[] = [];
  const add = (kind: Suggestion['kind'], p: { url: string; title: string }) => {
    if (out.length >= max || seen.some((u) => samePage(u, p.url))) return;
    seen.push(p.url);
    out.push({ key: `${kind}:${p.url}`, kind, url: p.url, title: p.title || hostOf(p.url), line: hostOf(p.url) });
  };
  if (!typed) {
    history.slice(0, 5).forEach((p) => add('history', p));
    return out;
  }
  const url = addressOf(typed);
  if (url === searchUrl(typed)) out.push({ key: 'search', kind: 'search', url, title: typed, line: 'Search Google' });
  else {
    out.push({ key: 'go', kind: 'go', url, title: url.replace(/^https?:\/\//i, ''), line: 'Go to this address' });
    seen.push(url);
  }
  const words = wordsOf(typed);
  bookmarks
    .filter((b) => hasAll(b, words))
    .slice(0, 3)
    .forEach((b) => add('bookmark', b));
  history.filter((p) => hasAll(p, words)).forEach((p) => add('history', p));
  return out;
}

/** A tab card's colour while there is no picture of the page: the same each time for a site. */
export function siteTint(url: string): { bg: string; ink: string } {
  let h = 0;
  for (const ch of hostOf(url)) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const c = CARD_SWATCHES[h % CARD_SWATCHES.length];
  return { bg: tint(c, 0.14), ink: c };
}
