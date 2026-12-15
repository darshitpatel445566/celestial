import { create } from 'zustand';

/** Where Add to note from the Look up sheet puts quotes: a note, and where in it (see the `quotes` command). */
export type LookupTarget = { noteId: string; anchor: string | null; title?: string };

type Search = {
  query: string | null;
  target: LookupTarget | null;
  open: (query: string, target: LookupTarget | null) => void;
  close: () => void;
};

export const useSearch = create<Search>()((set) => ({
  query: null,
  target: null,
  open: (query, target) => set({ query, target }),
  close: () => set({ query: null, target: null }),
}));

/**
 * Opens the Look up sheet over whatever is on screen. With a target, Add to note in it puts the
 * words there (under the looked-up line of a note, under a PDF's card); without one, it asks.
 */
export function openWebSearch(query: string, target?: LookupTarget | null) {
  const q = query.replace(/\s+/g, ' ').trim();
  if (q) useSearch.getState().open(q.slice(0, 300), target ?? null);
}

export const searchUrl = (query: string) => `https://www.google.com/search?q=${encodeURIComponent(query)}`;
