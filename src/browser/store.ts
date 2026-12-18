import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { appStorage } from '../lib/storage';
import { samePage } from './address';

/** A page as the Browser tab lists it */
export type WebPage = { url: string; title: string; at: number };

type Browser = {
  /** In the order they were added */
  bookmarks: WebPage[];
  /** Newest first, each page once */
  history: WebPage[];
  visit: (url: string, title: string) => void;
  /** Bookmarks the page, or un-bookmarks it; true when it is now bookmarked. */
  toggleBookmark: (url: string, title: string) => boolean;
  removeBookmark: (url: string) => void;
  forget: (url: string) => void;
  clearHistory: () => void;
};

const MAX_HISTORY = 150;

/** Bookmarks and the pages opened in Celestial's browser (kept on this phone). */
export const useBrowser = create<Browser>()(
  persist(
    (set, get) => ({
      bookmarks: [],
      history: [],
      visit: (url, title) =>
        set((s) => ({ history: [{ url, title, at: Date.now() }, ...s.history.filter((p) => !samePage(p.url, url))].slice(0, MAX_HISTORY) })),
      toggleBookmark: (url, title) => {
        const had = get().bookmarks.some((b) => samePage(b.url, url));
        set((s) => ({ bookmarks: had ? s.bookmarks.filter((b) => !samePage(b.url, url)) : [...s.bookmarks, { url, title, at: Date.now() }] }));
        return !had;
      },
      removeBookmark: (url) => set((s) => ({ bookmarks: s.bookmarks.filter((b) => b.url !== url) })),
      forget: (url) => set((s) => ({ history: s.history.filter((p) => p.url !== url) })),
      clearHistory: () => set({ history: [] }),
    }),
    {
      name: 'celestial-browser',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: (s) => ({ bookmarks: s.bookmarks, history: s.history }),
    }
  )
);
