import { useEffect, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';

import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { hostOf } from '../notes/linkMeta';
import { openNoteScreens } from '../notes/openNote';
import { appendToNote, linkBoxHtml, recentNotes, type NoteItem } from '../notes/sql';
import { changeNotes, notesDb } from '../notes/store';
import { Sheet } from '../ui/controls';
import { Icon, type IconName } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';
import { SiteIcon } from './SiteIcon';
import { bookmarkOf, folderName, useBrowser, type WebPage } from './store';

function Row({ icon, label, sub, onPress, onLongPress, on, danger, lead }: {
  icon?: IconName;
  label: string;
  sub?: string;
  onPress: () => void;
  onLongPress?: () => void;
  on?: boolean;
  danger?: boolean;
  lead?: React.ReactNode;
}) {
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} style={({ pressed }) => [s.row, pressed && s.pressed]} accessibilityRole="button" accessibilityState={on ? { selected: true } : undefined}>
      {lead ?? (icon ? <Icon name={icon} size={22} c={danger ? color.red : color.ink} /> : null)}
      <View style={s.flex}>
        <T v="body" c={danger ? color.red : color.ink} numberOfLines={1}>
          {label}
        </T>
        {sub ? (
          <T v="foot" c={color.ink2} numberOfLines={1}>
            {sub}
          </T>
        ) : null}
      </View>
      {on ? <Icon name="check" size={22} c={color.yellowDeep} /> : null}
    </Pressable>
  );
}

const Label = ({ text }: { text: string }) => (
  <T v="footMedium" c={color.ink2} style={s.label}>
    {text}
  </T>
);

/** Bookmarks bar, each folder, and a new one (named right here). */
function FolderChoices({ current, onPick }: { current: string | null | undefined; onPick: (folder: string | null) => void }) {
  const folders = useBrowser((st) => st.folders);
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const make = () => {
    if (!name.trim()) return;
    onPick(useBrowser.getState().addFolder(name));
    setNaming(false);
    setName('');
  };
  return (
    <>
      <Row icon="bookmark-outline" label="Bookmarks bar" on={current === null} onPress={() => onPick(null)} />
      {folders.map((f) => (
        <Row key={f.id} icon="folder-outline" label={f.name} on={current === f.id} onPress={() => onPick(f.id)} />
      ))}
      {naming ? (
        <View style={s.row}>
          <Icon name="folder-plus-outline" size={22} c={color.ink} />
          <TextInput
            autoFocus
            value={name}
            onChangeText={setName}
            onSubmitEditing={make}
            placeholder="Folder name"
            placeholderTextColor={color.ink3}
            returnKeyType="done"
            style={s.input}
          />
          <Pressable onPress={make} hitSlop={8} accessibilityRole="button" accessibilityLabel="Make the folder">
            <Icon name="check" size={24} c={color.ink} />
          </Pressable>
        </View>
      ) : (
        <Row icon="folder-plus-outline" label="New folder" onPress={() => setNaming(true)} />
      )}
    </>
  );
}

/**
 * Bookmark the page (in the bar or a folder), or add its link at the end of a note. The page's ⋯ menu
 * opens one `part`: Bookmark or Save to note.
 */
export function SavePageSheet({
  visible,
  onClose,
  url,
  title,
  part = 'both',
}: {
  visible: boolean;
  onClose: () => void;
  url: string;
  title: string;
  part?: 'bookmark' | 'note' | 'both';
}) {
  const showToast = useUi((st) => st.showToast);
  const saved = useBrowser((st) => st.bookmarks).find((b) => b.url === bookmarkOf(url)?.url) ?? null;
  const [notes, setNotes] = useState<NoteItem[] | null>(null);
  useEffect(() => {
    if (!visible) return;
    // Notes open on screen now are left out: their open copy would write over the added link.
    const open = new Set(openNoteScreens.values());
    notesDb()
      .then((db) => recentNotes(db, 12))
      .then((list) => setNotes(list.filter((n) => !open.has(n.id)).slice(0, 8)))
      .catch(() => setNotes([]));
  }, [visible]);

  const name = title || hostOf(url);
  const marks = part !== 'note';
  const links = part !== 'bookmark';
  const heading = part === 'note' ? 'Add the link to a note' : part === 'bookmark' ? (saved ? 'Bookmarked' : 'Bookmark this page') : 'Save this page';
  return (
    <Sheet visible={visible} onClose={onClose} title={heading}>
      <ScrollView style={s.scroll} keyboardShouldPersistTaps="handled">
        {marks && saved ? (
          <Row
            icon="star-off-outline"
            label="Remove bookmark"
            sub={`Now in ${folderName(saved.folder)}`}
            danger
            onPress={() => {
              useBrowser.getState().removeBookmark(saved.url);
              showToast('Bookmark removed', () => useBrowser.getState().bookmark(saved.url, saved.title, saved.folder ?? null), 'star-outline');
              onClose();
            }}
          />
        ) : null}
        {marks ? (
          <>
            <Label text={saved ? 'Move to' : 'Bookmark in'} />
            <FolderChoices
              current={saved ? (saved.folder ?? null) : undefined}
              onPick={(folder) => {
                useBrowser.getState().bookmark(url, name, folder);
                showToast(`Saved to ${folderName(folder)}`, undefined, 'star');
                onClose();
              }}
            />
          </>
        ) : null}
        {links && notes?.length ? <Label text={marks ? 'Or add the link at the end of a note' : 'At the end of'} /> : null}
        {links && notes && !notes.length ? (
          <T v="foot" c={color.ink2} style={s.empty}>
            No notes to add it to yet.
          </T>
        ) : null}
        {(links ? (notes ?? []) : []).map((n) => (
          <Row
            key={n.id}
            icon="note-text-outline"
            label={n.title || 'Untitled'}
            onPress={() => {
              changeNotes((db) => appendToNote(db, n.id, linkBoxHtml(url)))
                .then((ok) => showToast(ok ? `Link added at the end of “${n.title || 'Untitled'}”` : 'That note isn’t there any more', undefined, ok ? 'link-variant' : 'alert-circle-outline'))
                .catch((e: unknown) => {
                  logProblem('Adding a link to a note', e);
                  showToast('Couldn’t add the link', undefined, 'alert-circle-outline');
                });
              onClose();
            }}
          />
        ))}
      </ScrollView>
    </Sheet>
  );
}

/** What the Browser tab's bookmark sheet shows: a folder's bookmarks, one bookmark's options, or renaming a folder. */
export type BookmarkSheetState = { kind: 'folder'; id: string } | { kind: 'bookmark'; url: string } | { kind: 'rename'; id: string } | null;

export function BookmarkSheet({ state, onChange, onOpen }: { state: BookmarkSheetState; onChange: (s: BookmarkSheetState) => void; onOpen: (url: string) => void }) {
  const showToast = useUi((st) => st.showToast);
  const { bookmarks, folders } = useBrowser();
  const [name, setName] = useState('');
  const close = () => onChange(null);
  const folder = state && state.kind !== 'bookmark' ? folders.find((f) => f.id === state.id) : undefined;
  const page: WebPage | undefined = state?.kind === 'bookmark' ? bookmarks.find((b) => b.url === state.url) : undefined;

  const title = state?.kind === 'bookmark' ? (page?.title || (page ? hostOf(page.url) : '')) : state?.kind === 'rename' ? 'Rename folder' : (folder?.name ?? '');
  return (
    <Sheet visible={!!state && (!!folder || !!page)} onClose={close} title={title}>
      <ScrollView style={s.scroll} keyboardShouldPersistTaps="handled">
        {state?.kind === 'folder' && folder ? (
          <>
            {bookmarks
              .filter((b) => b.folder === folder.id)
              .map((b) => (
                <Row
                  key={b.url}
                  label={b.title || hostOf(b.url)}
                  sub={hostOf(b.url)}
                  lead={<SiteIcon url={b.url} size={22} />}
                  onPress={() => {
                    close();
                    onOpen(b.url);
                  }}
                  onLongPress={() => onChange({ kind: 'bookmark', url: b.url })}
                />
              ))}
            {bookmarks.some((b) => b.folder === folder.id) ? null : (
              <T v="foot" c={color.ink2} style={s.empty}>
                Empty. Save a page here from its ⋯ menu: Bookmark.
              </T>
            )}
            <Label text="Folder" />
            <Row
              icon="pencil-outline"
              label="Rename folder"
              onPress={() => {
                setName(folder.name);
                onChange({ kind: 'rename', id: folder.id });
              }}
            />
            <Row
              icon="folder-remove-outline"
              label="Delete folder"
              sub="Its bookmarks go back to the bar"
              danger
              onPress={() => {
                const before = useBrowser.getState();
                useBrowser.getState().deleteFolder(folder.id);
                showToast(`Folder “${folder.name}” deleted`, () => useBrowser.setState({ folders: before.folders, bookmarks: before.bookmarks }), 'folder-remove-outline');
                close();
              }}
            />
          </>
        ) : null}
        {state?.kind === 'bookmark' && page ? (
          <>
            <Row icon="open-in-app" label="Open" onPress={() => (close(), onOpen(page.url))} />
            <Label text="Move to" />
            <FolderChoices
              current={page.folder ?? null}
              onPick={(f) => {
                useBrowser.getState().bookmark(page.url, page.title, f);
                showToast(`Moved to ${folderName(f)}`, undefined, 'folder-move-outline');
                close();
              }}
            />
            <Label text="Bookmark" />
            <Row
              icon="star-off-outline"
              label="Remove bookmark"
              danger
              onPress={() => {
                const before = useBrowser.getState().bookmarks;
                useBrowser.getState().removeBookmark(page.url);
                showToast('Bookmark removed', () => useBrowser.setState({ bookmarks: before }), 'star-outline');
                close();
              }}
            />
          </>
        ) : null}
        {state?.kind === 'rename' && folder ? (
          <View style={s.row}>
            <TextInput
              autoFocus
              value={name}
              onChangeText={setName}
              onSubmitEditing={() => (useBrowser.getState().renameFolder(folder.id, name), close())}
              returnKeyType="done"
              style={s.input}
              accessibilityLabel="Folder name"
            />
            <Pressable onPress={() => (useBrowser.getState().renameFolder(folder.id, name), close())} hitSlop={8} accessibilityRole="button" accessibilityLabel="Save the name">
              <Icon name="check" size={24} c={color.ink} />
            </Pressable>
          </View>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  scroll: { maxHeight: 520 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: SIDE, minHeight: 52, paddingVertical: 8 },
  pressed: { backgroundColor: color.fill },
  label: { paddingHorizontal: SIDE, paddingTop: 16, paddingBottom: 4 },
  input: { flex: 1, fontSize: 16, color: color.ink, borderBottomWidth: 1, borderBottomColor: color.line, paddingVertical: 6 },
  empty: { paddingHorizontal: SIDE, paddingVertical: 8 },
});
