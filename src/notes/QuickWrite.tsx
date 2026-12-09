import { useRef, useState } from 'react';
import { Modal, Pressable, ScrollView, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, font, SIDE } from '../ui/theme';
import { FolderSheet, NewFolderSheet, rememberFolder } from './FolderSheet';
import { useKeyboardOverlap } from './keyboard';
import { folderPath, uuid } from './model';
import { createFolder, createNote, INBOX_ID, listFolders, purgeNotes } from './sql';
import { changeNotes, useNotesQuery } from './store';

const escape = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Typed text as the note's HTML: one paragraph per line. */
export function quickHtml(text: string): string {
  const lines = text.replace(/\r\n?/g, '\n').split('\n');
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines.map((l) => (l.trim() ? `<p>${escape(l)}</p>` : '<p></p>')).join('');
}

/**
 * "Write a quick note…": a title and text written right here, saved without opening the note.
 * Lands in Inbox on Notes home, or in the folder it was written in; the chip changes that.
 */
export function QuickWrite({
  bottom,
  defaultFolder = INBOX_ID,
}: {
  /** Distance of the box from the screen's bottom (it sits left of the + button) */
  bottom: number;
  defaultFolder?: string;
}) {
  const insets = useSafeAreaInsets();
  const folders = useNotesQuery('folders', listFolders).data ?? [];
  const textRef = useRef<TextInputInstance | null>(null);
  const showToast = useUi((s) => s.showToast);
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [folderId, setFolderId] = useState(defaultFolder);
  const [picking, setPicking] = useState(false);
  const [naming, setNaming] = useState(false);
  const { box, overlap } = useKeyboardOverlap();
  const empty = !title.trim() && !text.trim();
  const target = folders.some((f) => f.id === folderId) ? folderId : INBOX_ID;
  const place = folderPath(folders, target);

  const start = () => {
    tick();
    setFolderId(defaultFolder);
    setOpen(true);
  };

  const send = async () => {
    if (empty) return;
    const id = uuid();
    const body = text.replace(/\s+$/, '');
    const note = {
      id,
      folderId: target,
      font: 'sans' as const,
      title: title.trim(),
      html: quickHtml(body),
      text: body.trim(),
      checks: 0,
      checked: 0,
    };
    try {
      await changeNotes((db) => createNote(db, note));
    } catch (e) {
      logProblem('Saving a quick note', e);
      showToast('Couldn’t save the note. Try again.', undefined, 'alert-circle-outline');
      return;
    }
    tick();
    rememberFolder(target);
    setTitle('');
    setText('');
    setOpen(false);
    showToast(
      `Saved in ${place}`,
      () => {
        changeNotes((db) => purgeNotes(db, [id])).catch((e) => logProblem('Undoing a quick note', e));
      },
      'check'
    );
  };

  return (
    <>
      <Pressable
        onPress={start}
        style={({ pressed }) => [s.pill, { bottom }, pressed && s.pillPressed]}
        accessibilityRole="button"
        accessibilityLabel={`Write a quick note. Saves to ${place}`}>
        <Icon name="pencil-outline" size={20} c={color.ink2} />
        <T v="sub" c={color.ink2} numberOfLines={1} style={s.flex}>
          {title || text ? title || text : 'Write a quick note…'}
        </T>
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)} statusBarTranslucent>
        <View ref={box} style={StyleSheet.absoluteFill}>
          <Pressable style={[StyleSheet.absoluteFill, s.dim]} onPress={() => setOpen(false)} accessibilityLabel="Close" />
          <View style={[s.card, { bottom: overlap > 0 ? overlap + 8 : insets.bottom + 12 }]}>
            <TextInput
              value={title}
              onChangeText={setTitle}
              placeholder="Title"
              placeholderTextColor="#8E8C9E"
              style={s.title}
              autoFocus
              maxLength={200}
              returnKeyType="next"
              submitBehavior="submit"
              onSubmitEditing={() => textRef.current?.focus()}
              accessibilityLabel="Title"
            />
            <ScrollView style={s.textBox} keyboardShouldPersistTaps="handled">
              <TextInput
                ref={textRef}
                value={text}
                onChangeText={setText}
                placeholder="Write…"
                placeholderTextColor="#8E8C9E"
                style={s.text}
                multiline
                scrollEnabled={false}
                accessibilityLabel="Note text"
              />
            </ScrollView>
            <View style={s.row}>
              <Pressable
                onPress={() => setPicking(true)}
                style={({ pressed }) => [s.chip, pressed && s.chipPressed]}
                accessibilityRole="button"
                accessibilityLabel={`Saves to ${place}. Change folder`}>
                <Icon name={target === INBOX_ID ? 'inbox-outline' : 'folder-outline'} size={16} c={color.yellowDeep} />
                <T v="footMedium" numberOfLines={1} style={s.chipText}>
                  {place}
                </T>
                <Icon name="chevron-down" size={14} c={color.ink2} />
              </Pressable>
              <Pressable
                onPress={send}
                disabled={empty}
                style={({ pressed }) => [s.send, empty && s.off, pressed && s.sendPressed]}
                accessibilityRole="button"
                accessibilityLabel="Save note">
                <Icon name="arrow-up" size={22} c={color.ink} />
              </Pressable>
            </View>
          </View>
        </View>
        <FolderSheet
          visible={picking}
          title="Save this note in"
          folders={folders}
          current={target}
          onPick={(id) => {
            setFolderId(id);
            setPicking(false);
          }}
          onNewFolder={() => {
            setPicking(false);
            setNaming(true);
          }}
          onClose={() => setPicking(false)}
        />
        <NewFolderSheet
          visible={naming}
          folders={folders}
          onCreate={async (name) => {
            setNaming(false);
            const f = await changeNotes((db) => createFolder(db, name, null, uuid()));
            rememberFolder(f.id);
            setFolderId(f.id);
          }}
          onClose={() => setNaming(false)}
        />
      </Modal>
    </>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  pill: {
    position: 'absolute',
    left: 16,
    right: 20 + 60 + 10,
    height: 52,
    borderRadius: 26,
    backgroundColor: color.fill,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 18,
  },
  pillPressed: { backgroundColor: color.fillStrong },
  dim: { backgroundColor: 'rgba(29,27,58,0.28)' },
  card: {
    position: 'absolute',
    left: 12,
    right: 12,
    backgroundColor: color.bg,
    borderRadius: 20,
    paddingTop: 10,
    paddingBottom: 10,
    elevation: 10,
    shadowColor: color.ink,
    shadowOpacity: 0.2,
    shadowRadius: 20,
    shadowOffset: { width: 0, height: 6 },
  },
  title: {
    fontFamily: font.semibold,
    fontSize: 20,
    lineHeight: 26,
    color: color.ink,
    paddingHorizontal: SIDE - 4,
    paddingVertical: 6,
  },
  textBox: { maxHeight: 190 },
  text: {
    fontFamily: font.regular,
    fontSize: 17,
    lineHeight: 24,
    color: color.ink,
    paddingHorizontal: SIDE - 4,
    paddingVertical: 4,
    minHeight: 48,
    textAlignVertical: 'top',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, paddingTop: 6 },
  chip: {
    flexShrink: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: 34,
    paddingLeft: 10,
    paddingRight: 10,
    borderRadius: 17,
    backgroundColor: color.fill,
    marginRight: 'auto',
  },
  chipPressed: { backgroundColor: color.fillStrong },
  chipText: { flexShrink: 1 },
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.yellow, alignItems: 'center', justifyContent: 'center' },
  sendPressed: { backgroundColor: color.yellowDeep },
  off: { opacity: 0.4 },
});

