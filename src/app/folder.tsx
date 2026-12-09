import { router, useLocalSearchParams } from 'expo-router';
import { useMemo, useState } from 'react';
import { Alert, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { HOME_PAGES } from '../lib/pages';
import { useUi, type HomePage } from '../lib/store';
import { NewFolderSheet } from '../notes/FolderSheet';
import { QuickWrite } from '../notes/QuickWrite';
import { depthOf, displayTitle, folderAndInside, folderPath, MAX_FOLDER_DEPTH, previewOf, rowDate, sectionsOf, uuid } from '../notes/model';
import { FolderRow, NoteRow, SectionLabel, folderIcon } from '../notes/rows';
import {
  createFolder,
  deleteFolder,
  folderCounts,
  INBOX_ID,
  listFolders,
  listNotes,
  renameFolder,
  undoDeleteFolder,
} from '../notes/sql';
import { changeNotes, useNotesQuery } from '../notes/store';
import { AddButton } from '../ui/AddMenu';
import { BAR_HEIGHT, BottomBar } from '../ui/BottomBar';
import { Icon } from '../ui/Icon';
import { PopupMenu, useAnchor } from '../ui/popups';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';

type Params = { id: string; from?: string };

/** One folder (Inbox too): its subfolders, then its notes by date. Notes in subfolders show here as well. */
export default function FolderScreen() {
  const { id, from } = useLocalSearchParams<Params>();
  const insets = useSafeAreaInsets();
  const showToast = useUi((s) => s.showToast);
  const setHomePage = useUi((s) => s.setHomePage);
  const menu = useAnchor<'more'>();
  const [naming, setNaming] = useState<null | 'sub' | 'rename'>(null);

  const { data } = useNotesQuery(`folder:${id}`, async (db) => {
    const folders = await listFolders(db);
    const ids = folderAndInside(folders, id);
    return { folders, notes: await listNotes(db, ids), counts: await folderCounts(db) };
  });
  const folders = useMemo(() => data?.folders ?? [], [data]);
  const folder = folders.find((f) => f.id === id);
  const isInbox = id === INBOX_ID;
  const subfolders = useMemo(
    () => folders.filter((f) => f.parentId === id).sort((a, b) => a.name.localeCompare(b.name)),
    [folders, id]
  );
  const sections = useMemo(
    () => sectionsOf(data?.notes ?? [], { byDay: isInbox, pinned: (n) => n.pinFolder && n.folderId === id }),
    [data, isInbox, id]
  );
  const count = data?.notes.length ?? 0;
  const inside = folderAndInside(folders, id).length - 1;
  const countLine =
    count === 0 && inside === 0
      ? 'No notes yet'
      : `${count} ${count === 1 ? 'note' : 'notes'}${inside > 0 ? ` in ${inside + 1} folders` : ''}`;

  // A subfolder's own path, said from here: "Stoicism", not "Philosophy › Stoicism".
  const here = folder ? folderPath(folders, id) : '';
  const pathFromHere = (fid: string) => (fid === id ? undefined : folderPath(folders, fid).slice(here.length + 3));
  const subTotal = (fid: string) =>
    folderAndInside(folders, fid).reduce((sum, x) => sum + (data?.counts[x] ?? 0), 0);

  const name = folder?.name ?? (isInbox ? 'Inbox' : '');
  const canNest = !!folder && !isInbox && depthOf(folders, id) < MAX_FOLDER_DEPTH;

  const confirmDelete = () => {
    const total = count;
    Alert.alert(
      `Delete “${name}”?`,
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
            const done = await changeNotes((db) => deleteFolder(db, id));
            router.back();
            showToast(
              `Deleted “${name}”`,
              () => {
                changeNotes((db) => undoDeleteFolder(db, done)).catch(() => {});
              },
              'delete-outline'
            );
          },
        },
      ]
    );
  };

  const goPage = (page: HomePage) => {
    setHomePage(page);
    router.dismissTo('/');
  };

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.back} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Back to ${from || 'Notes'}`}>
          <Icon name="chevron-left" size={30} c={color.ink} />
          <T v="body" numberOfLines={1} style={s.backText}>
            {from || 'Notes'}
          </T>
        </Pressable>
        {folder && !isInbox ? (
          <Pressable
            ref={menu.ref('more')}
            onPress={() => menu.show('more')}
            style={s.iconBtn}
            accessibilityRole="button"
            accessibilityLabel="Folder options">
            <Icon name="dots-horizontal" size={24} c={color.ink} />
          </Pressable>
        ) : null}
      </View>

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + BAR_HEIGHT + 100 }}>
        <View style={s.titleBox}>
          <T v="title" numberOfLines={2}>
            {name}
          </T>
          <T v="foot" c={color.ink2}>
            {data ? countLine : ' '}
          </T>
        </View>

        {subfolders.length ? (
          <>
            <SectionLabel title="Folders" />
            <View style={s.topLine} />
            {subfolders.map((f) => (
              <FolderRow
                key={f.id}
                icon={folderIcon(f)}
                name={f.name}
                count={subTotal(f.id)}
                onPress={() => router.push({ pathname: '/folder', params: { id: f.id, from: name } })}
              />
            ))}
          </>
        ) : null}

        {sections.map((sec) => (
          <View key={sec.title}>
            <SectionLabel title={sec.title} />
            <View style={s.topLine} />
            {sec.notes.map((n) => (
              <NoteRow
                key={n.id}
                title={displayTitle(n)}
                date={rowDate(n.updatedAt)}
                preview={previewOf(n)}
                path={pathFromHere(n.folderId)}
                onPress={() => router.push({ pathname: '/note', params: { id: n.id, from: name } })}
              />
            ))}
          </View>
        ))}

        {data && count === 0 ? (
          <T v="sub" c={color.ink2} style={s.empty}>
            {isInbox ? 'Inbox is empty. Tap + to write a note.' : 'No notes here yet. Tap + to write one.'}
          </T>
        ) : null}
      </ScrollView>

      <QuickWrite bottom={insets.bottom + BAR_HEIGHT + 20} defaultFolder={id} />
      <AddButton
        bottom={insets.bottom + BAR_HEIGHT + 16}
        noteFolder={name || 'Inbox'}
        onPick={(choice) => {
          if (choice === 'note') router.push({ pathname: '/note', params: { folder: id, from: name } });
          else router.push({ pathname: '/edit', params: { kind: choice } });
        }}
      />
      <BottomBar tabs={HOME_PAGES} value="notes" onChange={goPage} onReselect={goPage} />

      <PopupMenu
        anchor={menu.rectFor('more')}
        plain
        width={230}
        options={[
          ...(canNest ? [{ key: 'sub' as const, label: 'New subfolder', icon: 'folder-plus-outline' as const }] : []),
          { key: 'rename' as const, label: 'Rename', icon: 'pencil-outline' as const },
          { key: 'delete' as const, label: 'Delete folder', icon: 'delete-outline' as const, danger: true, dividerBefore: true },
        ]}
        onSelect={(k) => {
          if (k === 'delete') confirmDelete();
          else setNaming(k);
        }}
        onClose={menu.close}
      />
      <NewFolderSheet
        visible={naming === 'sub'}
        folders={folders}
        parent={id}
        onCreate={async (n, parent) => {
          setNaming(null);
          await changeNotes((db) => createFolder(db, n, parent, uuid()));
        }}
        onClose={() => setNaming(null)}
      />
      <NewFolderSheet
        visible={naming === 'rename'}
        title="Rename folder"
        button="Rename"
        initial={name}
        folders={folders.filter((f) => f.id !== id)}
        parent={folder?.parentId ?? null}
        onCreate={async (n) => {
          setNaming(null);
          await changeNotes((db) => renameFolder(db, id, n));
        }}
        onClose={() => setNaming(null)}
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 2,
    paddingRight: 8,
  },
  back: { flexDirection: 'row', alignItems: 'center', minHeight: 44, maxWidth: 240, paddingRight: 8 },
  backText: { flexShrink: 1, marginLeft: -2 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  titleBox: { paddingHorizontal: SIDE, gap: 2 },
  topLine: { height: StyleSheet.hairlineWidth, backgroundColor: color.line },
  empty: { paddingHorizontal: SIDE, paddingTop: 24 },
});
