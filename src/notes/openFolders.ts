import { create } from 'zustand';

import { folderTree } from './model';
import type { Folder } from './sql';

type Open = {
  /** Folders whose subfolders show, on Notes home and in the side panel */
  folders: Record<string, boolean>;
  /** The side panel's Tags section */
  tags: boolean;
  toggleFolder: (id: string) => void;
  toggleTags: () => void;
};

/**
 * What is opened in the folder lists. Kept in memory only: everything starts closed when the app
 * starts, and stays as you left it while the app keeps running.
 */
export const useOpenFolders = create<Open>()((set) => ({
  folders: {},
  tags: false,
  toggleFolder: (id) => set((s) => ({ folders: { ...s.folders, [id]: !s.folders[id] } })),
  toggleTags: () => set((s) => ({ tags: !s.tags })),
}));

/** The folder tree with only what shows: a subfolder shows while every folder above it is open. */
export function visibleTree(folders: Folder[], open: Record<string, boolean>) {
  const tree = folderTree(folders);
  const shown: typeof tree = [];
  const hiddenUnder: (string | null)[] = [];
  for (const l of tree) {
    hiddenUnder.length = l.depth;
    if (hiddenUnder.some(Boolean)) {
      hiddenUnder.push(l.folder.id);
      continue;
    }
    shown.push(l);
    hiddenUnder.push(l.hasChildren && !open[l.folder.id] ? l.folder.id : null);
  }
  return shown;
}
