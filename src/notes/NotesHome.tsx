import { router } from 'expo-router';
import { useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { useUi } from '../lib/store';
import { Icon } from '../ui/Icon';
import { PopupMenu, useAnchor } from '../ui/popups';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';
import { folderMenuOptions, useFolderActions, type FolderAction } from './folderActions';
import { NewFolderSheet } from './FolderSheet';
import { folderTree, uuid } from './model';
import { folderIcon, FolderRow, folderTint, SectionLabel } from './rows';
import { createFolder, folderCounts, listDeleted, listFolders, type Folder } from './sql';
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

/** The Notes page: Inbox, your folders (subfolders open in place), Recently deleted. */
export function NotesHome({ bottomSpace }: { bottomSpace: number }) {
  const showToast = useUi((s) => s.showToast);
  const { data } = useNotesQuery('notes-home', async (db) => ({
    folders: await listFolders(db),
    counts: await folderCounts(db),
    deleted: (await listDeleted(db)).length,
  }));
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [naming, setNaming] = useState(false);
  const menu = useAnchor<'more'>();
  // Holding a folder: its options pop up beside it.
  const hold = useAnchor<string>();

  const folders = useMemo(() => data?.folders ?? [], [data]);
  const actions = useFolderActions(folders);
  const held = hold.openKey ? folders.find((f) => f.id === hold.openKey) : undefined;
  const sums = useMemo(() => totals(folders, data?.counts ?? {}), [folders, data]);
  // A subfolder shows while every folder above it is open.
  const lines = useMemo(() => {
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
  }, [folders, open]);

  const makeFolder = async (name: string, _parent: string | null, folderColor: string) => {
    setNaming(false);
    const f = await changeNotes((db) => createFolder(db, name, null, uuid(), { color: folderColor }));
    showToast(`Folder “${f.name}” made`, undefined, 'folder-outline');
  };

  return (
    <View style={s.flex}>
      <View style={s.header}>
        <T v="title">Notes</T>
        <Pressable
          ref={menu.ref('more')}
          onPress={() => menu.show('more')}
          style={s.iconBtn}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel="More">
          <Icon name="dots-horizontal" size={24} c={color.ink} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: bottomSpace }}>
        <SectionLabel title="Folders" action="New folder" onAction={() => setNaming(true)} />
        <View style={s.topLine} />
        {lines.map((l) => (
          <FolderRow
            key={l.folder.id}
            icon={folderIcon(l.folder)}
            tint={folderTint(l.folder)}
            name={l.folder.name}
            count={sums[l.folder.id] ?? 0}
            depth={l.depth}
            open={!!open[l.folder.id]}
            onToggle={l.hasChildren ? () => setOpen((o) => ({ ...o, [l.folder.id]: !o[l.folder.id] })) : undefined}
            onPress={() => router.push({ pathname: '/notes/folder', params: { id: l.folder.id, from: 'Notes' } })}
            rowRef={hold.ref(l.folder.id)}
            onLongPress={l.folder.kind === 'inbox' ? undefined : () => hold.show(l.folder.id)}
          />
        ))}
        <FolderRow
          icon="trash-can-outline"
          name="Recently deleted"
          count={data?.deleted ?? 0}
          onPress={() => router.push({ pathname: '/notes/deleted', params: { from: 'Notes' } })}
        />
        {data && folders.length <= 1 ? (
          <T v="foot" c={color.ink2} style={s.hint}>
            New notes land in Inbox. Make folders to keep them by topic.
          </T>
        ) : null}
      </ScrollView>
      <PopupMenu
        anchor={menu.rectFor('more')}
        plain
        width={220}
        options={[{ key: 'folder', label: 'New folder', icon: 'folder-plus-outline' }]}
        onSelect={() => setNaming(true)}
        onClose={menu.close}
      />
      <NewFolderSheet visible={naming} folders={folders} onCreate={makeFolder} onClose={() => setNaming(false)} />
      <PopupMenu
        anchor={held ? hold.rectFor(held.id) : null}
        plain
        width={240}
        options={held ? folderMenuOptions(held, folders) : []}
        onSelect={(k: FolderAction) => held && actions.run(held, k)}
        onClose={hold.close}
      />
      {actions.sheets}
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  header: {
    height: 60,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: SIDE,
    paddingRight: 8,
  },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  topLine: { height: StyleSheet.hairlineWidth, backgroundColor: color.line },
  hint: { paddingHorizontal: SIDE, paddingTop: 14 },
});
