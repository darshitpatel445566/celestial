import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { folderMenuOptions, useFolderActions, type FolderAction } from '../../../notes/folderActions';
import { depthOf, folderAndInside, folderPath, MAX_FOLDER_DEPTH, sectionsOf } from '../../../notes/model';
import { NoteListRow, PickHeader, useNoteActions } from '../../../notes/noteActions';
import { QuickPill } from '../../../notes/QuickNote';
import { FolderRow, Group, GROUP_BG, PINNED_BG, SectionLabel, folderIcon, folderTint } from '../../../notes/rows';
import { SidePanelButton } from '../../../notes/SidePanel';
import { CLAUDE_ID, folderCounts, INBOX_ID, isFixedFolder, listFolders, listNotes, TEMPLATES_ID } from '../../../notes/sql';
import { useNotesQuery, useRefreshOnFocus } from '../../../notes/store';
import { AddButton, newNoteParams } from '../../../ui/AddMenu';
import { BAR_HEIGHT } from '../../../ui/BottomBar';
import { Icon } from '../../../ui/Icon';
import { PopupMenu, useAnchor } from '../../../ui/popups';
import { T } from '../../../ui/Text';
import { color, SIDE } from '../../../ui/theme';

type Params = { id: string; from?: string };

/** One folder (Inbox too): its folders, then its notes by date. Notes in subfolders show here as well. */
export default function FolderScreen() {
  const { id, from } = useLocalSearchParams<Params>();
  const insets = useSafeAreaInsets();
  const menu = useAnchor<'more'>();
  // Holding a folder inside: its options pop up beside it.
  const hold = useAnchor<string>();
  useRefreshOnFocus();

  const { data } = useNotesQuery(`folder:${id}`, async (db) => {
    const folders = await listFolders(db);
    const ids = folderAndInside(folders, id);
    return { folders, notes: await listNotes(db, ids), counts: await folderCounts(db) };
  });
  const folders = useMemo(() => data?.folders ?? [], [data]);
  const folder = folders.find((f) => f.id === id);
  const actions = useFolderActions(folders);
  const notes = useNoteActions({ notes: data?.notes ?? [], folders, scope: { kind: 'folder', folderId: id } });
  const held = hold.openKey ? folders.find((f) => f.id === hold.openKey) : undefined;
  const isInbox = id === INBOX_ID;
  const isTemplates = id === TEMPLATES_ID;
  const isClaude = id === CLAUDE_ID;
  const subfolders = useMemo(
    () => folders.filter((f) => f.parentId === id).sort((a, b) => a.name.localeCompare(b.name)),
    [folders, id]
  );
  const sections = useMemo(
    () => sectionsOf(data?.notes ?? [], { byDay: isInbox, pinned: (n) => n.pinnedIn.includes(id) }),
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
  // Folders go three levels deep; Inbox and Templates have none inside them.
  const canNest = !!folder && !isInbox && !isFixedFolder(folder) && depthOf(folders, id) < MAX_FOLDER_DEPTH;

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      {notes.picking ? (
        <PickHeader actions={notes} />
      ) : (
        <View style={s.header}>
          <Pressable
            onPress={() => router.back()}
            style={s.back}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`Back to ${from || 'Notes'}`}>
            <Icon name="chevron-left" size={30} c={color.ink} />
            <T v="body" numberOfLines={1} style={s.backText}>
              {from || 'Notes'}
            </T>
          </Pressable>
          <View style={s.headRight}>
            <SidePanelButton />
            {folder && folder.kind === 'folder' ? (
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
        </View>
      )}

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + BAR_HEIGHT + 100 }}>
        <View style={s.titleBox}>
          {folder && !isInbox ? (
            <Icon name={folder.kind === 'folder' ? 'folder' : folderIcon(folder)} size={26} c={folderTint(folder)} style={s.titleIcon} />
          ) : null}
          <View style={s.flex}>
            <T v="title" numberOfLines={2}>
              {name}
            </T>
            <T v="foot" c={color.ink2}>
              {data ? (isTemplates ? countLine.replace(/note(s?)\b/, 'template$1') : countLine) : ' '}
            </T>
          </View>
        </View>
        {isTemplates ? (
          <T v="foot" c={color.ink2} style={s.hint}>
            Notes to start from: on a new note, or a part of one from a note’s + → Template. {'{date}'}, {'{time}'} and{' '}
            {'{day}'} are filled in when one is used.
          </T>
        ) : null}

        {(subfolders.length || canNest) && !notes.picking ? (
          <>
            <SectionLabel
              title="Folders"
              action={canNest ? 'New folder' : undefined}
              onAction={() => folder && actions.run(folder, 'sub')}
            />
            {subfolders.length ? (
              <Group>
                {subfolders.map((f) => (
                  <FolderRow
                    key={f.id}
                    icon={folderIcon(f)}
                    tint={folderTint(f)}
                    name={f.name}
                    count={subTotal(f.id)}
                    onPress={() => router.push({ pathname: '/notes/folder', params: { id: f.id, from: name } })}
                    rowRef={hold.ref(f.id)}
                    onLongPress={() => hold.show(f.id)}
                    bg={GROUP_BG}
                  />
                ))}
              </Group>
            ) : null}
            {subfolders.length === 0 ? (
              <T v="foot" c={color.ink2} style={s.hint}>
                No folders inside yet.
              </T>
            ) : null}
          </>
        ) : null}

        {sections.map((sec) => {
          const pinned = sec.title === 'Pinned';
          return (
            <View key={sec.title}>
              <SectionLabel title={sec.title} icon={pinned ? 'pin' : undefined} />
              <Group pinned={pinned}>
                {sec.notes.map((n) => (
                  <NoteListRow
                    key={n.id}
                    note={n}
                    path={pathFromHere(n.folderId)}
                    from={name}
                    actions={notes}
                    bg={pinned ? PINNED_BG : GROUP_BG}
                  />
                ))}
              </Group>
            </View>
          );
        })}

        {data && count === 0 ? (
          <T v="sub" c={color.ink2} style={s.empty}>
            {isInbox
              ? 'Inbox is empty. Tap + to write a note.'
              : isClaude
                ? 'No pages. Pages Claude pushes to Celestial arrive here and in the Claude tab.'
                : isTemplates
                  ? 'No templates. Tap + to write one, or use ⋯ → Save as template on any note.'
                  : 'No notes here yet. Tap + to write one.'}
          </T>
        ) : null}
      </ScrollView>

      {notes.picking ? null : (
        <>
          <QuickPill bottom={insets.bottom + BAR_HEIGHT + 20} folderId={id} from={name || 'Notes'} />
          <AddButton
            bottom={insets.bottom + BAR_HEIGHT + 16}
            noteFolder={name || 'Inbox'}
            onPick={(choice) => {
              if (choice === 'reminder' || choice === 'alarm') router.push({ pathname: '/edit', params: { kind: choice } });
              else router.push({ pathname: '/note', params: { folder: id, from: name, ...newNoteParams(choice) } });
            }}
          />
        </>
      )}

      <PopupMenu
        anchor={menu.rectFor('more')}
        plain
        width={240}
        options={folder ? folderMenuOptions(folder, folders) : []}
        onSelect={(k: FolderAction) => folder && actions.run(folder, k, () => router.back())}
        onClose={menu.close}
      />
      <PopupMenu
        anchor={held ? hold.rectFor(held.id) : null}
        plain
        width={240}
        options={held ? folderMenuOptions(held, folders) : []}
        onSelect={(k: FolderAction) => held && actions.run(held, k)}
        onClose={hold.close}
      />
      {actions.sheets}
      {notes.sheets}
      {notes.bar}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 2,
    paddingRight: 8,
  },
  back: { flexDirection: 'row', alignItems: 'center', minHeight: 44, maxWidth: 220, paddingRight: 8 },
  headRight: { flexDirection: 'row', alignItems: 'center' },
  backText: { flexShrink: 1, marginLeft: -2 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  titleBox: { paddingHorizontal: SIDE, flexDirection: 'row', alignItems: 'flex-start', gap: 10 },
  titleIcon: { marginTop: 5 },
  hint: { paddingHorizontal: SIDE, paddingTop: 10 },
  empty: { paddingHorizontal: SIDE, paddingTop: 24 },
});
