import { useState } from 'react';
import { Alert } from 'react-native';

import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import type { MenuOption } from '../ui/popups';
import { NewFolderSheet } from './FolderSheet';
import { depthOf, folderAndInside, MAX_FOLDER_DEPTH, uuid } from './model';
import {
  createFolder,
  deleteFolder,
  folderCounts,
  INBOX_ID,
  setFavourite,
  TEMPLATES_ID,
  undoDeleteFolder,
  updateFolder,
  type Folder,
} from './sql';
import { changeNotes, notesDb } from './store';

export type FolderAction = 'fav' | 'sub' | 'edit' | 'delete';

/**
 * What ⋯ and holding a folder offer: favourite (a tile on Notes home), a folder inside it (three
 * levels at most), name and colour, delete.
 */
export function folderMenuOptions(folder: Folder, folders: Folder[]): MenuOption<FolderAction>[] {
  // Inbox and Templates are always there, as they are.
  if (folder.id === INBOX_ID || folder.id === TEMPLATES_ID) return [];
  const canNest = depthOf(folders, folder.id) < MAX_FOLDER_DEPTH;
  return [
    {
      key: 'fav',
      label: folder.favourite ? 'Remove from favourites' : 'Add to favourites',
      icon: folder.favourite ? 'star-off-outline' : 'star-outline',
    },
    ...(canNest ? [{ key: 'sub' as const, label: 'New folder inside', icon: 'folder-plus-outline' as const }] : []),
    { key: 'edit', label: 'Name and colour', icon: 'palette-outline' },
    { key: 'delete', label: 'Delete folder', icon: 'delete-outline', danger: true, dividerBefore: true },
  ];
}

/**
 * Runs a folder's options (from ⋯ or from holding its row) and holds the sheets they open.
 * Render `sheets` once on the screen.
 */
export function useFolderActions(folders: Folder[]) {
  const showToast = useUi((s) => s.showToast);
  const [sheet, setSheet] = useState<{ mode: 'sub' | 'edit'; folder: Folder } | null>(null);

  const confirmDelete = async (folder: Folder, onDeleted?: () => void) => {
    const ids = folderAndInside(folders, folder.id);
    let total = 0;
    try {
      const counts = await folderCounts(await notesDb());
      total = ids.reduce((sum, x) => sum + (counts[x] ?? 0), 0);
    } catch (e) {
      logProblem('Counting notes in a folder', e);
    }
    const inside = ids.length - 1;
    Alert.alert(
      `Delete “${folder.name}”?`,
      total
        ? `Its ${total === 1 ? 'note goes' : `${total} notes go`} to Recently deleted for 30 days${inside ? ', with the folders inside it' : ''}.`
        : inside
          ? 'The folders inside it go too.'
          : 'It has no notes.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const done = await changeNotes((db) => deleteFolder(db, folder.id));
            onDeleted?.();
            showToast(
              `Deleted “${folder.name}”`,
              () => {
                changeNotes((db) => undoDeleteFolder(db, done)).catch((e) => logProblem('Undoing a folder delete', e));
              },
              'delete-outline'
            );
          },
        },
      ]
    );
  };

  /** `onDeleted`: after a delete (the folder's own screen goes back). */
  const run = (folder: Folder, action: FolderAction, onDeleted?: () => void) => {
    if (action === 'delete') confirmDelete(folder, onDeleted).catch((e) => logProblem('Deleting a folder', e));
    else if (action === 'fav') {
      const on = !folder.favourite;
      changeNotes((db) => setFavourite(db, folder.id, on))
        .then(() =>
          showToast(
            on ? `“${folder.name}” is a favourite` : `“${folder.name}” is no longer a favourite`,
            undefined,
            on ? 'star-outline' : 'star-off-outline'
          )
        )
        .catch((e) => logProblem('Changing a favourite', e));
    } else setSheet({ mode: action, folder });
  };

  const target = sheet?.folder;
  const sheets = (
    <>
      <NewFolderSheet
        visible={sheet?.mode === 'sub'}
        folders={folders}
        parent={target?.id ?? null}
        onCreate={async (name, parent, folderColor) => {
          setSheet(null);
          const f = await changeNotes((db) => createFolder(db, name, parent, uuid(), { color: folderColor }));
          showToast(`Folder “${f.name}” made in ${target?.name ?? 'Notes'}`, undefined, 'folder-outline');
        }}
        onClose={() => setSheet(null)}
      />
      <NewFolderSheet
        visible={sheet?.mode === 'edit'}
        title="Name and colour"
        button="Save"
        initial={target?.name ?? ''}
        initialColor={target?.color}
        folders={folders.filter((f) => f.id !== target?.id)}
        parent={target?.parentId ?? null}
        onCreate={async (name, _parent, folderColor) => {
          setSheet(null);
          if (target) await changeNotes((db) => updateFolder(db, target.id, { name, color: folderColor }));
        }}
        onClose={() => setSheet(null)}
      />
    </>
  );

  return { run, sheets };
}
