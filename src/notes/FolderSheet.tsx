import { useMemo, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  useWindowDimensions,
  View,
  type TextInputInstance,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tick } from '../lib/haptics';
import { appStorage } from '../lib/storage';
import { Icon } from '../ui/Icon';
import { SearchField } from '../ui/SearchField';
import { T } from '../ui/Text';
import { color, font, SIDE } from '../ui/theme';
import { readableTint, SWATCHES } from './colors';
import { ColorPicker } from './ColorPicker';
import { depthOf, folderPath, folderTree, MAX_FOLDER_DEPTH } from './model';
import { folderIcon, folderTint, GOLD_TEXT } from './rows';
import { isFixedFolder, recentNotes, searchNotes, TEMPLATES_ID, type Folder, type NoteItem } from './sql';
import { useNotesQuery } from './store';

const RECENT_KEY = 'notes.recentFolders';

function recentIds(): string[] {
  try {
    const raw = appStorage.getItem(RECENT_KEY);
    const list = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(list) ? list.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

/** Remembers the last folders notes went to, for the Recent list. */
export function rememberFolder(id: string) {
  const next = [id, ...recentIds().filter((x) => x !== id)].slice(0, 3);
  appStorage.setItem(RECENT_KEY, JSON.stringify(next));
}

/**
 * Pick a folder (moving a note, or where a new note saves): find by name, recent ones, then all
 * of them with subfolders under their parents, and "New folder" at the bottom.
 */
export function FolderSheet({
  visible,
  title,
  folders,
  current,
  onPick,
  onNewFolder,
  onClose,
  onPickNote,
  currentNote,
}: {
  visible: boolean;
  title: string;
  folders: Folder[];
  /** Shown with a tick */
  current?: string;
  onPick: (folderId: string) => void;
  /** Opens the New folder sheet; the new folder is picked once made (no row without it) */
  onNewFolder?: () => void;
  onClose: () => void;
  /** Given: a second tab, "A note", to put the writing at the end of a note instead */
  onPickNote?: (n: { id: string; title: string }) => void;
  currentNote?: string;
}) {
  const insets = useSafeAreaInsets();
  const [query, setQuery] = useState('');
  const [tab, setTab] = useState<'folder' | 'note'>('folder');
  const [noteQuery, setNoteQuery] = useState('');
  const asked = noteQuery.trim();
  const { data: noteRows } = useNotesQuery(
    `into-note:${visible && tab === 'note' ? 'open' : 'shut'}:${asked}`,
    async (db): Promise<NoteItem[]> => {
      if (!visible || tab !== 'note') return [];
      const found = asked
        ? await searchNotes(db, { query: asked, sort: 'best', limit: 40 })
        : await recentNotes(db, 40);
      return found.filter((n) => n.folderId !== TEMPLATES_ID);
    },
  );
  const tree = useMemo(() => folderTree(folders), [folders]);
  const q = query.trim().toLowerCase();
  const found = q ? tree.filter((l) => l.folder.name.toLowerCase().includes(q)) : tree;
  const recent = q
    ? []
    : recentIds()
        .map((id) => folders.find((f) => f.id === id))
        .filter((f): f is Folder => !!f)
        .slice(0, 2);

  const pick = (id: string) => {
    tick();
    rememberFolder(id);
    setQuery('');
    onPick(id);
  };

  const row = (key: string, f: Folder, label: string, depth: number) => (
    <Pressable
      key={key}
      onPress={() => pick(f.id)}
      style={({ pressed }) => [s.row, { paddingLeft: SIDE + depth * 32 }, pressed && s.pressed]}
      accessibilityRole="button"
      accessibilityState={{ selected: f.id === current }}>
      <Icon name={folderIcon(f)} size={21} c={folderTint(f)} />
      <T v="body" style={s.flex} numberOfLines={1}>
        {label}
      </T>
      {f.id === current ? <Icon name="check" size={20} c={GOLD_TEXT} /> : null}
    </Pressable>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Close" />
      <View style={[s.sheet, { paddingBottom: insets.bottom + 8 }]}>
        <View style={s.head}>
          <T v="headline" numberOfLines={1} style={s.flex}>
            {title}
          </T>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button">
            <T v="body" c={GOLD_TEXT}>
              Cancel
            </T>
          </Pressable>
        </View>
        {onPickNote ? (
          <View style={s.tabs}>
            {(['folder', 'note'] as const).map((t) => (
              <Pressable
                key={t}
                onPress={() => setTab(t)}
                style={[s.tab, tab === t && s.tabOn]}
                accessibilityRole="tab"
                accessibilityState={{ selected: tab === t }}>
                <T v="sub" c={tab === t ? color.ink : color.ink2}>
                  {t === 'folder' ? 'A folder' : 'A note'}
                </T>
              </Pressable>
            ))}
          </View>
        ) : null}
        {onPickNote && tab === 'note' ? (
          <>
            <SearchField value={noteQuery} onChange={setNoteQuery} placeholder="Find a note" />
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.list}>
              {!asked && noteRows?.length ? (
                <T v="footMedium" c={color.ink2} style={s.label}>
                  Recent
                </T>
              ) : null}
              {(noteRows ?? []).map((n) => (
                <Pressable
                  key={n.id}
                  onPress={() => {
                    tick();
                    setNoteQuery('');
                    setTab('folder');
                    onPickNote({ id: n.id, title: n.title });
                  }}
                  style={({ pressed }) => [s.row, pressed && s.pressed]}
                  accessibilityRole="button"
                  accessibilityState={{ selected: n.id === currentNote }}>
                  <Icon name="note-text-outline" size={21} c={color.ink2} />
                  <View style={s.flex}>
                    <T v="body" numberOfLines={1}>
                      {n.title || 'Untitled'}
                    </T>
                    <T v="foot" c={color.ink2} numberOfLines={1}>
                      {folderPath(folders, n.folderId)}
                    </T>
                  </View>
                  {n.id === currentNote ? <Icon name="check" size={20} c={GOLD_TEXT} /> : null}
                </Pressable>
              ))}
              {asked && noteRows && !noteRows.length ? (
                <T v="sub" c={color.ink2} style={s.none}>
                  No note with “{asked}”.
                </T>
              ) : null}
            </ScrollView>
          </>
        ) : (
          <>
            <SearchField value={query} onChange={setQuery} placeholder="Find a folder" />
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={s.list}>
              {recent.length ? (
                <>
                  <T v="footMedium" c={color.ink2} style={s.label}>
                    Recent
                  </T>
                  {recent.map((f) => row(`r-${f.id}`, f, folderPath(folders, f.id), 0))}
                  <T v="footMedium" c={color.ink2} style={s.label}>
                    All folders
                  </T>
                </>
              ) : null}
              {found
                .filter((l) => !isFixedFolder(l.folder))
                .map((l) => row(l.folder.id, l.folder, l.folder.name, q ? 0 : l.depth))}
              {q && found.length === 0 ? (
                <T v="sub" c={color.ink2} style={s.none}>
                  No folder called “{query.trim()}”.
                </T>
              ) : null}
              {onNewFolder ? (
                <Pressable
                  onPress={() => {
                    tick();
                    onNewFolder();
                  }}
                  style={({ pressed }) => [s.row, pressed && s.pressed]}
                  accessibilityRole="button">
                  <Icon name="folder-plus-outline" size={21} c={GOLD_TEXT} />
                  <T v="body" c={GOLD_TEXT} style={s.flex}>
                    New folder
                  </T>
                </Pressable>
              ) : null}
              {/* The fixed place, below a band: Templates. */}
              {found.some((l) => isFixedFolder(l.folder)) ? <View style={s.rule} /> : null}
              {found.filter((l) => isFixedFolder(l.folder)).map((l) => row(l.folder.id, l.folder, l.folder.name, 0))}
            </ScrollView>
          </>
        )}
      </View>
    </Modal>
  );
}

/**
 * Name a folder and pick its colour: a new one (inside `parent` when given, three levels at most),
 * or an existing one (`initial` and `initialColor`; leave that folder out of `folders` so its own
 * name isn't "taken").
 */
export function NewFolderSheet({
  visible,
  folders,
  parent,
  title = 'New folder',
  button = 'Make folder',
  initial = '',
  initialColor,
  onCreate,
  onClose,
}: {
  visible: boolean;
  folders: Folder[];
  parent?: string | null;
  title?: string;
  button?: string;
  initial?: string;
  initialColor?: string;
  onCreate: (name: string, parentId: string | null, color: string) => void;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { height: windowHeight } = useWindowDimensions();
  const input = useRef<TextInputInstance | null>(null);
  // A new folder starts on one of the ready colours, in turn.
  const suggested = initialColor ?? SWATCHES[folders.length % SWATCHES.length];
  const [name, setName] = useState(initial);
  const [pickedColor, setPickedColor] = useState(suggested);
  const [dragging, setDragging] = useState(false);
  // A new folder can go at the top level or inside any folder with room for one more level.
  const making = initialColor === undefined;
  const [where, setWhere] = useState<string | null>(parent ?? null);
  const [choosingWhere, setChoosingWhere] = useState(false);
  // Fresh each time it opens.
  const [shown, setShown] = useState(visible);
  if (visible !== shown) {
    setShown(visible);
    if (visible) {
      setName(initial);
      setPickedColor(suggested);
      setWhere(parent ?? null);
      setChoosingWhere(false);
    }
  }
  // Inbox and Templates hold notes only.
  const canHold = (id: string) => {
    const f = folders.find((x) => x.id === id);
    return id !== 'inbox' && !(f && isFixedFolder(f)) && depthOf(folders, id) < MAX_FOLDER_DEPTH;
  };
  const inside = where && canHold(where) ? where : null;
  const places = useMemo(
    () => folderTree(folders).filter((l) => l.folder.kind === 'folder' && canHold(l.folder.id)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [folders],
  );
  const clean = name.trim();
  const taken = folders.some(
    (f) => (f.parentId ?? null) === inside && f.name.trim().toLowerCase() === clean.toLowerCase(),
  );
  const create = () => {
    if (!clean || taken) return;
    if (clean === initial.trim() && initialColor !== undefined && pickedColor === initialColor) {
      onClose();
      return;
    }
    tick();
    onCreate(clean, inside, pickedColor);
    setName('');
  };
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
      statusBarTranslucent
      // In a Modal, autoFocus can't raise the keyboard on Android; focusing once it shows can.
      onShow={() => {
        setTimeout(() => input.current?.focus(), 60);
      }}>
      <Pressable style={s.backdrop} onPress={onClose} accessibilityLabel="Close" />
      {/* Near the top, so the keyboard never covers it. */}
      <View style={[s.dialog, { top: insets.top + 56, maxHeight: windowHeight - insets.top - insets.bottom - 72 }]}>
        <View style={s.head}>
          <T v="headline" style={s.flex}>
            {title}
          </T>
          <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button">
            <T v="body" c={GOLD_TEXT}>
              Cancel
            </T>
          </Pressable>
        </View>
        <ScrollView keyboardShouldPersistTaps="handled" bounces={false} scrollEnabled={!dragging}>
          {making ? (
            <>
              <Pressable
                onPress={() => setChoosingWhere((c) => !c)}
                style={({ pressed }) => [s.whereRow, pressed && s.pressedRow]}
                accessibilityRole="button"
                accessibilityLabel={`Where: ${inside ? folderPath(folders, inside) : 'top level'}. Change`}>
                <T v="sub" c={color.ink2}>
                  In
                </T>
                <T v="body" numberOfLines={1} style={s.flex}>
                  {inside ? folderPath(folders, inside) : 'Notes (top level)'}
                </T>
                <Icon name={choosingWhere ? 'chevron-up' : 'chevron-down'} size={22} c={color.ink2} />
              </Pressable>
              {choosingWhere ? (
                <View style={s.places}>
                  {[null, ...places.map((l) => l.folder.id)].map((id) => {
                    const line = id ? places.find((l) => l.folder.id === id) : undefined;
                    const chosen = (inside ?? null) === id;
                    return (
                      <Pressable
                        key={id ?? 'top'}
                        onPress={() => {
                          tick();
                          setWhere(id);
                          setChoosingWhere(false);
                          // Back to typing the name.
                          input.current?.focus();
                        }}
                        style={({ pressed }) => [
                          s.place,
                          { paddingLeft: SIDE + (line ? line.depth * 18 : 0) },
                          pressed && s.pressedRow,
                        ]}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: chosen }}>
                        <Icon
                          name={line ? folderIcon(line.folder) : 'notebook-outline'}
                          size={20}
                          c={line ? folderTint(line.folder) : color.ink2}
                        />
                        <T v="body" numberOfLines={1} style={s.flex}>
                          {line ? line.folder.name : 'Notes (top level)'}
                        </T>
                        {chosen ? <Icon name="check" size={20} c={GOLD_TEXT} /> : null}
                      </Pressable>
                    );
                  })}
                </View>
              ) : null}
            </>
          ) : inside ? (
            <T v="foot" c={color.ink2} style={s.where}>
              Inside {folderPath(folders, inside)}
            </T>
          ) : null}
          <View style={s.nameRow}>
            <Icon name="folder" size={24} c={readableTint(pickedColor)} />
            <TextInput
              ref={input}
              value={name}
              onChangeText={setName}
              placeholder="Name"
              placeholderTextColor={color.ink3}
              style={s.nameInput}
              maxLength={80}
              returnKeyType="done"
              onSubmitEditing={create}
            />
          </View>
          {taken ? (
            <T v="foot" c={color.red} style={s.where}>
              There is already a folder called “{clean}” here.
            </T>
          ) : null}
          <T v="footMedium" c={color.ink2} style={s.colorLabel}>
            Colour
          </T>
          <View style={s.colors}>
            <ColorPicker value={pickedColor} onChange={setPickedColor} onDragging={setDragging} />
          </View>
          <Pressable
            onPress={create}
            disabled={!clean || taken}
            style={({ pressed }) => [s.make, (!clean || taken) && s.off, pressed && s.makePressed]}
            accessibilityRole="button">
            <T v="headline">{button}</T>
          </Pressable>
        </ScrollView>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  backdrop: { ...StyleSheet.absoluteFill, backgroundColor: 'rgba(29,27,58,0.32)' },
  sheet: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    maxHeight: '86%',
    backgroundColor: color.bg,
    borderTopLeftRadius: 22,
    borderTopRightRadius: 22,
    overflow: 'hidden',
  },
  dialog: {
    position: 'absolute',
    left: 16,
    right: 16,
    paddingBottom: 16,
    backgroundColor: color.bg,
    borderRadius: 22,
    overflow: 'hidden',
    elevation: 8,
  },
  head: {
    minHeight: 56,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: SIDE,
    backgroundColor: color.fillStrong,
  },
  list: { paddingBottom: 12 },
  label: { paddingHorizontal: SIDE, paddingTop: 14, paddingBottom: 4 },
  tabs: { flexDirection: 'row', gap: 8, paddingHorizontal: SIDE, paddingBottom: 10 },
  tab: {
    flex: 1,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: color.fill,
  },
  tabOn: { backgroundColor: color.yellowSoft },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    minHeight: 50,
    paddingHorizontal: SIDE,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
  pressed: { backgroundColor: color.fill },
  none: { paddingHorizontal: SIDE, paddingVertical: 14 },
  // Parts your folders from the fixed place (Templates).
  rule: { height: 8, marginTop: 12, backgroundColor: color.fill },
  where: { paddingHorizontal: SIDE, paddingTop: 10 },
  whereRow: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 48, paddingHorizontal: SIDE },
  pressedRow: { backgroundColor: color.fill },
  places: {
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
  },
  place: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 44, paddingRight: SIDE },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: SIDE,
    marginTop: 14,
    height: 50,
    paddingLeft: 12,
    borderRadius: 12,
    backgroundColor: color.fill,
  },
  nameInput: {
    flex: 1,
    height: 50,
    paddingRight: 14,
    fontFamily: font.regular,
    fontSize: 17,
    color: color.ink,
  },
  colorLabel: { paddingHorizontal: SIDE, paddingTop: 16, paddingBottom: 8 },
  colors: { paddingHorizontal: SIDE - 4 },
  make: {
    marginHorizontal: SIDE,
    marginTop: 16,
    height: 52,
    borderRadius: 26,
    backgroundColor: color.yellow,
    alignItems: 'center',
    justifyContent: 'center',
  },
  makePressed: { backgroundColor: color.yellowDeep },
  off: { opacity: 0.4 },
});
