import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { Sheet } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { SearchField } from '../ui/SearchField';
import { T } from '../ui/Text';
import { color } from '../ui/theme';
import type { NoteLinkAttrs } from './editor/protocol';
import { newSectionId, noteName, sectionsOf, type NoteSection } from './links';
import { listFolders, notesHtml, recentNotes, searchNotes, setSectionId, TEMPLATES_ID, type NoteItem } from './sql';
import { notesDb, useNotesQuery } from './store';

type Row = { note: NoteItem; sections: NoteSection[] };

/**
 * The note's + → Link to a note: a search box and the notes edited last (not this note, not
 * templates). Tap a note to link it; a note with headings has › to show its parts, and a part can
 * be linked on its own. The link goes in at the cursor.
 */
export function LinkNoteSheet({
  visible,
  noteId,
  onPick,
  onClose,
}: {
  visible: boolean;
  /** The note being linked from (left out of the list) */
  noteId: string;
  onPick: (link: NoteLinkAttrs) => void;
  onClose: () => void;
}) {
  const [query, setQuery] = useState('');
  // What is looked for, a moment after typing stops.
  const [asked, setAsked] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setAsked(query.trim()), query.trim() ? 200 : 0);
    return () => clearTimeout(t);
  }, [query]);

  const folders = useNotesQuery('folders', listFolders).data;
  const { data: rows } = useNotesQuery(`link-sheet:${visible ? 'open' : 'shut'}:${noteId}:${asked}`, async (db): Promise<Row[]> => {
    if (!visible) return [];
    const found: NoteItem[] = asked ? await searchNotes(db, { query: asked, sort: 'best', limit: 40 }) : await recentNotes(db, 40);
    const list = found.filter((n) => n.id !== noteId && n.folderId !== TEMPLATES_ID).slice(0, 30);
    const html = await notesHtml(
      db,
      list.map((n) => n.id)
    );
    return list.map((note) => ({ note, sections: sectionsOf(html.get(note.id) ?? '') }));
  });
  const folderName = useMemo(() => new Map((folders ?? []).map((f) => [f.id, f.name])), [folders]);

  const reset = () => {
    setQuery('');
    setAsked('');
    setOpenId(null);
  };
  const close = () => {
    reset();
    onClose();
  };

  const pickNote = (n: NoteItem) => {
    tick();
    reset();
    onPick({ note: n.id, section: null, label: noteName(n) });
  };

  const pickPart = async (n: NoteItem, part: NoteSection) => {
    tick();
    let sid = part.sid;
    if (!sid) {
      // A part linked for the first time gets its link id written into its heading.
      try {
        sid = await setSectionId(await notesDb(), n.id, part.index, newSectionId());
      } catch (e) {
        logProblem('Linking a part of a note', e);
        return;
      }
    }
    reset();
    onPick({ note: n.id, section: sid, label: `${noteName(n)} › ${part.title}` });
  };

  return (
    <Sheet visible={visible} onClose={close} title="Link to a note">
      <SearchField value={query} onChange={setQuery} placeholder="Find a note" style={s.search} />
      <T v="foot" c={color.ink2} style={s.hint}>
        {asked ? 'Tap a note to link it; › shows its parts.' : 'Edited last. Tap a note to link it; › shows its parts.'}
      </T>
      <ScrollView style={s.list} keyboardShouldPersistTaps="handled">
        {(rows ?? []).map(({ note, sections }) => {
          const open = openId === note.id;
          const top = Math.min(...sections.map((p) => p.level), 3);
          return (
            <View key={note.id}>
              <View style={s.noteRow}>
                <Pressable
                  onPress={() => pickNote(note)}
                  style={({ pressed }) => [s.noteMain, pressed && s.pressed]}
                  accessibilityRole="button"
                  accessibilityLabel={`Link ${noteName(note)}`}>
                  <Icon name="note-text-outline" size={22} c={color.ink2} />
                  <View style={s.flex}>
                    <T v="body" numberOfLines={1}>
                      {noteName(note)}
                    </T>
                    <T v="foot" c={color.ink2} numberOfLines={1}>
                      {folderName.get(note.folderId) ?? 'Inbox'}
                    </T>
                  </View>
                </Pressable>
                {sections.length ? (
                  <Pressable
                    onPress={() => {
                      tick();
                      setOpenId(open ? null : note.id);
                    }}
                    hitSlop={4}
                    style={({ pressed }) => [s.toggle, pressed && s.pressed]}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: open }}
                    accessibilityLabel={open ? `Hide the parts of ${noteName(note)}` : `Show the parts of ${noteName(note)}`}>
                    <Icon name={open ? 'chevron-down' : 'chevron-right'} size={22} c={color.ink2} />
                  </Pressable>
                ) : null}
              </View>
              {open
                ? sections.map((part) => (
                    <Pressable
                      key={`${note.id}-${part.index}`}
                      onPress={() => void pickPart(note, part)}
                      style={({ pressed }) => [s.partRow, { paddingLeft: 38 + (part.level - top) * 18 }, pressed && s.pressed]}
                      accessibilityRole="button"
                      accessibilityLabel={`Link ${part.title}, in ${noteName(note)}`}>
                      <T v="body" numberOfLines={1} style={s.flex}>
                        {part.title}
                      </T>
                    </Pressable>
                  ))
                : null}
            </View>
          );
        })}
        {rows && !rows.length ? (
          <T v="sub" c={color.ink2} style={s.empty}>
            {asked ? `No note has “${asked}”.` : 'No other notes yet.'}
          </T>
        ) : null}
      </ScrollView>
    </Sheet>
  );
}

const s = StyleSheet.create({
  // The sheet has its own side margin; the box lines up with its title.
  search: { marginHorizontal: 0, marginTop: 0, marginBottom: 6 },
  hint: { paddingBottom: 6 },
  // Shrinks with the keyboard up, so the search box stays in view.
  list: { maxHeight: 480, flexShrink: 1 },
  noteRow: { flexDirection: 'row', alignItems: 'center' },
  noteMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 56, paddingRight: 8 },
  toggle: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center', borderRadius: 24 },
  // Under the note's name, a step in for each smaller heading.
  partRow: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingRight: 8 },
  pressed: { backgroundColor: color.fill },
  empty: { paddingVertical: 16 },
  flex: { flex: 1 },
});
