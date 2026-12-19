import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { tick } from '../lib/haptics';
import { useUi } from '../lib/store';
import { Icon } from '../ui/Icon';
import { PopupMenu, useAnchor } from '../ui/popups';
import { TabHeader } from '../ui/TabHeader';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';
import { FavouriteTiles } from './FavouriteTiles';
import { folderMenuOptions, useFolderActions, type FolderAction } from './folderActions';
import { NewFolderSheet } from './FolderSheet';
import { favouriteFolders, folderPath, uuid } from './model';
import { NoteListRow, PickHeader, useNoteActions } from './noteActions';
import { revisionCounts } from './revisionDb';
import { useOpenFolders, visibleTree } from './openFolders';
import { folderIcon, FolderRow, folderTint, Group, GROUP_BG, PINNED_BG, SectionLabel } from './rows';
import { SidePanelButton } from './SidePanel';
import { createFolder, folderCounts, isFixedFolder, listDeleted, listFolders, listPinnedHome, type Folder } from './sql';
import { changeNotes, useNotesQuery } from './store';

/** Total notes in a folder and the folders inside it. */
function totals(folders: Folder[], counts: Record<string, number>): Record<string, number> {
  const out: Record<string, number> = {};
  const add = (id: string, n: number, seen: Set<string>) => {
    out[id] = (out[id] ?? 0) + n;
    const parent = folders.find((f) => f.id === id)?.parentId;
    if (parent && !seen.has(parent)) {
      seen.add(parent);
      add(parent, n, seen);
    }
  };
  for (const f of folders) out[f.id] = out[f.id] ?? 0;
  for (const [id, n] of Object.entries(counts)) add(id, n, new Set([id]));
  return out;
}

/**
 * The Notes page: notes pinned here, favourite folders as tiles, then Inbox and your folders
 * (subfolders open in place), and Recently deleted.
 */
export function NotesHome({ bottomSpace }: { bottomSpace: number }) {
  const showToast = useUi((s) => s.showToast);
  const { data } = useNotesQuery('notes-home', async (db) => ({
    folders: await listFolders(db),
    counts: await folderCounts(db),
    deleted: (await listDeleted(db)).length,
    revision: await revisionCounts(db),
    pinned: await listPinnedHome(db),
  }));
  const open = useOpenFolders((o) => o.folders);
  const toggleFolder = useOpenFolders((o) => o.toggleFolder);
  const [naming, setNaming] = useState(false);
  // Holding a folder: its options pop up beside it.
  const hold = useAnchor<string>();

  const folders = useMemo(() => data?.folders ?? [], [data]);
  const pinned = useMemo(() => data?.pinned ?? [], [data]);
  const favourites = useMemo(() => favouriteFolders(folders), [folders]);
  const actions = useFolderActions(folders);
  const notes = useNoteActions({ notes: pinned, folders, scope: { kind: 'home' } });
  // A folder held in the list, or its tile ("tile:<id>").
  const heldId = hold.openKey?.replace(/^tile:/, '');
  const heldFolder = heldId ? folders.find((f) => f.id === heldId) : undefined;
  const sums = useMemo(() => totals(folders, data?.counts ?? {}), [folders, data]);
  const openFolder = (f: Folder) => router.push({ pathname: '/notes/folder', params: { id: f.id, from: 'Notes' } });
  const lines = useMemo(() => visibleTree(folders, open), [folders, open]);
  // Your folders in one card; the fixed places (Templates, Claude, Recently deleted) in their own below.
  const ownLines = lines.filter((l) => !isFixedFolder(l.folder));
  const fixedLines = lines.filter((l) => isFixedFolder(l.folder));
  const folderLine = (l: (typeof lines)[number]) => (
    <FolderRow
      key={l.folder.id}
      icon={folderIcon(l.folder)}
      tint={folderTint(l.folder)}
      name={l.folder.name}
      count={sums[l.folder.id] ?? 0}
      depth={l.depth}
      open={!!open[l.folder.id]}
      onToggle={l.hasChildren ? () => toggleFolder(l.folder.id) : undefined}
      onPress={() => openFolder(l.folder)}
      rowRef={hold.ref(l.folder.id)}
      onLongPress={l.folder.kind !== 'folder' ? undefined : () => hold.show(l.folder.id)}
      bg={GROUP_BG}
    />
  );

  const makeFolder = async (name: string, parent: string | null, folderColor: string) => {
    setNaming(false);
    const f = await changeNotes((db) => createFolder(db, name, parent, uuid(), { color: folderColor }));
    showToast(`Folder “${f.name}” made`, undefined, 'folder-outline');
  };

  return (
    <View style={s.flex}>
      {notes.picking ? <PickHeader actions={notes} /> : <TabHeader title="Notes" leading={<SidePanelButton />} />}
      <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace }}>
        {notes.picking ? null : (
          <Pressable
            onPress={() => {
              tick();
              router.push('/notes/search');
            }}
            style={({ pressed }) => [s.search, pressed && s.searchPressed]}
            accessibilityRole="search"
            accessibilityLabel="Search notes">
            <Icon name="magnify" size={20} c={color.ink2} />
            <T v="body" c={color.ink2}>
              Search
            </T>
          </Pressable>
        )}
        {pinned.length ? (
          <>
            <SectionLabel title="Pinned" icon="pin" />
            <Group pinned>
              {pinned.map((n) => (
                <NoteListRow
                  key={n.id}
                  note={n}
                  path={folderPath(folders, n.folderId)}
                  from="Notes"
                  actions={notes}
                  bg={PINNED_BG}
                />
              ))}
            </Group>
          </>
        ) : null}

        {favourites.length && !notes.picking ? (
          <>
            <SectionLabel title="Favourites" />
            <FavouriteTiles
              folders={favourites}
              counts={sums}
              onOpen={openFolder}
              onHold={(f) => hold.show(`tile:${f.id}`)}
              tileRef={(id) => hold.ref(`tile:${id}`)}
            />
          </>
        ) : null}

        {notes.picking ? null : (
          <>
            <SectionLabel title="Folders" action="New folder" onAction={() => setNaming(true)} />
            <Group>{ownLines.map(folderLine)}</Group>
            {data && folders.filter((f) => !isFixedFolder(f)).length <= 1 ? (
              <T v="foot" c={color.ink2} style={s.hint}>
                New notes land in Inbox. Make folders to keep them by topic.
              </T>
            ) : null}
            <View style={s.groupGap} />
            <Group>
              {fixedLines.map(folderLine)}
              <FolderRow
                icon="calendar-sync"
                name={data?.revision.due ? `Revision · ${data.revision.due} due` : 'Revision'}
                count={data?.revision.total ?? 0}
                onPress={() => router.push({ pathname: '/notes/revision', params: { from: 'Notes' } })}
                bg={GROUP_BG}
              />
              <FolderRow
                icon="trash-can-outline"
                name="Recently deleted"
                count={data?.deleted ?? 0}
                onPress={() => router.push({ pathname: '/notes/deleted', params: { from: 'Notes' } })}
                bg={GROUP_BG}
              />
            </Group>
          </>
        )}
      </ScrollView>
      <NewFolderSheet visible={naming} folders={folders} onCreate={makeFolder} onClose={() => setNaming(false)} />
      <PopupMenu
        anchor={heldFolder ? (hold.rectFor(heldFolder.id) ?? hold.rectFor(`tile:${heldFolder.id}`)) : null}
        plain
        width={250}
        options={heldFolder ? folderMenuOptions(heldFolder, folders) : []}
        onSelect={(k: FolderAction) => heldFolder && actions.run(heldFolder, k)}
        onClose={hold.close}
      />
      {actions.sheets}
      {notes.sheets}
      {notes.bar}
    </View>
  );
}

const s = StyleSheet.create({
  groupGap: { height: 16 },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 42,
    marginHorizontal: SIDE,
    marginTop: 4,
    marginBottom: 6,
    paddingHorizontal: 12,
    borderRadius: 12,
    backgroundColor: color.fill,
  },
  searchPressed: { opacity: 0.7 },
  flex: { flex: 1 },
  hint: { paddingHorizontal: SIDE, paddingTop: 14 },
});
