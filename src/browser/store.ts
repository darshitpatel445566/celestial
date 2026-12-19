import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';

import { appStorage } from '../lib/storage';
import { samePage } from './address';

/** A page as the Browser tab lists it; a bookmark's `folder` (none: the bookmarks bar). */
export type WebPage = { url: string; title: string; at: number; folder?: string | null };
export type BookmarkFolder = { id: string; name: string };

/** An open tab: the page it shows, and when it was last looked at. */
export type WebTab = { id: string; url: string; title: string; at: number };
/** Tabs kept together, as in Safari: "Tabs", "Mill research"…; `current`: the one last shown. */
export type TabGroup = { id: string; name: string; tabs: WebTab[]; current: string | null };

/** Tabs one group can hold. Only the tab on screen is loaded; the rest open again when shown. */
export const MAX_TABS = 400;
const FIRST_GROUP: TabGroup = { id: 'tabs', name: 'Tabs', tabs: [], current: null };
const newId = (p: string) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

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

  groups: TabGroup[];
  /** The group new tabs open in */
  active: string;
  /** A new tab (in the active group) showing the page; null when that group is full */
  openTab: (url: string, title?: string) => string | null;
  /** Shows this tab (its group becomes the active one) */
  showTab: (id: string) => void;
  /** The page a tab shows now */
  setTabPage: (id: string, url: string, title: string) => void;
  closeTab: (id: string) => void;
  closeAllTabs: (groupId: string) => void;
  /** A new group, made the active one; its id */
  addGroup: (name: string) => string;
  renameGroup: (id: string, name: string) => void;
  /** Its tabs close with it (one group always stays) */
  deleteGroup: (id: string) => void;
  switchGroup: (id: string) => void;
  /** False when that group is full */
  moveTab: (id: string, groupId: string) => boolean;
  /** A new group holding all the tabs of another (moved there), made the active one; its id */
  addGroupWith: (name: string, fromId: string) => string;

  /** The tab the Browser tab shows (null: its start page). Pages opened from a note show on top instead. */
  browserPage: string | null;
  /** Shows a tab in the Browser tab (it becomes the one looked at last), or its start page (null) */
  setBrowserPage: (id: string | null) => void;
};

/** A tab and the group it is in. */
export function findTab(groups: TabGroup[], id: string | null | undefined): { tab: WebTab; group: TabGroup } | null {
  if (!id) return null;
  for (const group of groups) {
    const tab = group.tabs.find((t) => t.id === id);
    if (tab) return { tab, group };
  }
  return null;
}

/** The one to show after `id` closes: the most recently looked at of the rest. */
const nextOf = (tabs: WebTab[], id: string) =>
  tabs.filter((t) => t.id !== id).reduce<WebTab | null>((b, t) => (!b || t.at > b.at ? t : b), null)?.id ?? null;

const withGroup = (groups: TabGroup[], id: string, f: (g: TabGroup) => TabGroup) => groups.map((g) => (g.id === id ? f(g) : g));

const MAX_HISTORY = 150;

export const bookmarkOf = (url: string) => useBrowser.getState().bookmarks.find((b) => samePage(b.url, url)) ?? null;
export const folderName = (id: string | null | undefined) =>
  (id && useBrowser.getState().folders.find((f) => f.id === id)?.name) || 'Bookmarks bar';

/** Bookmarks, their folders and the pages opened in Celestial's browser (kept on this phone). */
export const useBrowser = create<Browser>()(
  persist(
    (set, get) => ({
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

      groups: [FIRST_GROUP],
      active: FIRST_GROUP.id,
      openTab: (url, title = '') => {
        const s = get();
        const group = s.groups.find((g) => g.id === s.active) ?? s.groups[0];
        if (!group) return null;
        if (group.tabs.length >= MAX_TABS) return null;
        const tab: WebTab = { id: newId('t'), url, title, at: Date.now() };
        set({ active: group.id, groups: withGroup(s.groups, group.id, (g) => ({ ...g, tabs: [...g.tabs, tab], current: tab.id })) });
        return tab.id;
      },
      showTab: (id) =>
        set((s) => {
          const found = findTab(s.groups, id);
          if (!found) return s;
          const at = Date.now();
          return {
            active: found.group.id,
            groups: withGroup(s.groups, found.group.id, (g) => ({ ...g, current: id, tabs: g.tabs.map((t) => (t.id === id ? { ...t, at } : t)) })),
          };
        }),
      setTabPage: (id, url, title) =>
        set((s) => {
          const found = findTab(s.groups, id);
          if (!found || (found.tab.url === url && found.tab.title === title)) return s;
          return { groups: withGroup(s.groups, found.group.id, (g) => ({ ...g, tabs: g.tabs.map((t) => (t.id === id ? { ...t, url, title } : t)) })) };
        }),
      closeTab: (id) =>
        set((s) => {
          const found = findTab(s.groups, id);
          if (!found) return s;
          return {
            groups: withGroup(s.groups, found.group.id, (g) => ({
              ...g,
              tabs: g.tabs.filter((t) => t.id !== id),
              current: g.current === id ? nextOf(g.tabs, id) : g.current,
            })),
          };
        }),
      closeAllTabs: (groupId) => set((s) => ({ groups: withGroup(s.groups, groupId, (g) => ({ ...g, tabs: [], current: null })) })),
      addGroup: (name) => {
        const id = newId('g');
        set((s) => ({ active: id, groups: [...s.groups, { id, name: name.trim() || 'New group', tabs: [], current: null }] }));
        return id;
      },
      renameGroup: (id, name) => set((s) => ({ groups: withGroup(s.groups, id, (g) => ({ ...g, name: name.trim() || g.name })) })),
      deleteGroup: (id) =>
        set((s) => {
          const rest = s.groups.filter((g) => g.id !== id);
          const groups = rest.length ? rest : [{ ...FIRST_GROUP }];
          return { groups, active: s.active === id || !rest.length ? groups[0].id : s.active };
        }),
      switchGroup: (id) => set((s) => (s.groups.some((g) => g.id === id) ? { active: id } : s)),
      moveTab: (id, groupId) => {
        const s = get();
        const found = findTab(s.groups, id);
        const to = s.groups.find((g) => g.id === groupId);
        if (!found || !to || found.group.id === groupId) return true;
        if (to.tabs.length >= MAX_TABS) return false;
        let groups = withGroup(s.groups, found.group.id, (g) => ({
          ...g,
          tabs: g.tabs.filter((t) => t.id !== id),
          current: g.current === id ? nextOf(g.tabs, id) : g.current,
        }));
        groups = withGroup(groups, groupId, (g) => ({ ...g, tabs: [...g.tabs, found.tab], current: g.current ?? id }));
        set({ groups });
        return true;
      },
      addGroupWith: (name, fromId) => {
        const id = newId('g');
        set((s) => {
          const from = s.groups.find((g) => g.id === fromId);
          const emptied = withGroup(s.groups, fromId, (g) => ({ ...g, tabs: [], current: null }));
          return { active: id, groups: [...emptied, { id, name: name.trim() || 'New group', tabs: from?.tabs ?? [], current: from?.current ?? null }] };
        });
        return id;
      },

      browserPage: null,
      setBrowserPage: (id) => {
        if (id) get().showTab(id);
        set({ browserPage: id });
      },
    }),
    {
      name: 'celestial-browser',
      version: 2,
      storage: createJSONStorage(() => appStorage),
      // v1 had no tabs: one empty group to start with.
      migrate: (old, version) => {
        const o = (old ?? {}) as Partial<Browser>;
        return version < 2 ? { ...o, groups: [FIRST_GROUP], active: FIRST_GROUP.id } : o;
      },
      partialize: (s) => ({ bookmarks: s.bookmarks, folders: s.folders, history: s.history, groups: s.groups, active: s.active, browserPage: s.browserPage }),
    }
  )
);
