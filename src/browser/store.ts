import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { appStorage } from '../lib/storage';
import { samePage } from './address';

/** A page as the Browser tab lists it; a bookmark's `folder` (none: the bookmarks bar). */
export type WebPage = { url: string; title: string; at: number; folder?: string | null };
export type BookmarkFolder = { id: string; name: string };

type Browser = {
  /** In the order they were added */
  bookmarks: WebPage[];
  folders: BookmarkFolder[];
  /** Newest first, each page once */
  history: WebPage[];
  visit: (url: string, title: string) => void;
  /** Bookmarks the page in a folder (null: the bar), or moves it there if it is already a bookmark. */
  bookmark: (url: string, title: string, folder: string | null) => void;
  removeBookmark: (url: string) => void;
  /** A new folder's id */
  addFolder: (name: string) => string;
  renameFolder: (id: string, name: string) => void;
  /** Its bookmarks go back to the bar. */
  deleteFolder: (id: string) => void;
  forget: (url: string) => void;
  clearHistory: () => void;
};

const MAX_HISTORY = 150;

export const bookmarkOf = (url: string) => useBrowser.getState().bookmarks.find((b) => samePage(b.url, url)) ?? null;
export const folderName = (id: string | null | undefined) =>
  (id && useBrowser.getState().folders.find((f) => f.id === id)?.name) || 'Bookmarks bar';

/** Bookmarks, their folders and the pages opened in Celestial's browser (kept on this phone). */
export const useBrowser = create<Browser>()(
  persist(
    (set) => ({
      bookmarks: [],
      folders: [],
      history: [],
      visit: (url, title) =>
        set((s) => ({ history: [{ url, title, at: Date.now() }, ...s.history.filter((p) => !samePage(p.url, url))].slice(0, MAX_HISTORY) })),
      bookmark: (url, title, folder) =>
        set((s) => {
          const had = s.bookmarks.find((b) => samePage(b.url, url));
          if (had) return { bookmarks: s.bookmarks.map((b) => (b === had ? { ...b, folder } : b)) };
          return { bookmarks: [...s.bookmarks, { url, title, at: Date.now(), folder }] };
        }),
      removeBookmark: (url) => set((s) => ({ bookmarks: s.bookmarks.filter((b) => b.url !== url) })),
      addFolder: (name) => {
        const id = `f${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
        set((s) => ({ folders: [...s.folders, { id, name: name.trim() || 'New folder' }] }));
        return id;
      },
      renameFolder: (id, name) => set((s) => ({ folders: s.folders.map((f) => (f.id === id ? { ...f, name: name.trim() || f.name } : f)) })),
      deleteFolder: (id) =>
        set((s) => ({
          folders: s.folders.filter((f) => f.id !== id),
          bookmarks: s.bookmarks.map((b) => (b.folder === id ? { ...b, folder: null } : b)),
        })),
      forget: (url) => set((s) => ({ history: s.history.filter((p) => p.url !== url) })),
      clearHistory: () => set({ history: [] }),
    }),
    {
      name: 'celestial-browser',
      version: 1,
      storage: createJSONStorage(() => appStorage),
      partialize: (s) => ({ bookmarks: s.bookmarks, folders: s.folders, history: s.history }),
    }
  )
);
