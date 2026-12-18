import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { fmtDay, fmtTime, repeatLabel } from '../lib/format';
import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { titleOf } from '../lib/schedule';
import { appStorage } from '../lib/storage';
import { useStore } from '../lib/store';
import type { Item } from '../lib/types';
import { Chip, Sheet } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { SearchField } from '../ui/SearchField';
import { T } from '../ui/Text';
import { color } from '../ui/theme';
import type { LinkCardAttrs, NoteLinkAttrs } from './editor/protocol';
import { newSectionId, noteName, sectionsOf, type NoteSection } from './links';
import { listFolders, notesHtml, recentNotes, searchNotes, setSectionId, TEMPLATES_ID, type NoteItem } from './sql';
import { notesDb, useNotesQuery } from './store';

type Row = { note: NoteItem; sections: NoteSection[] };
type Tab = 'note' | 'alarm' | 'reminder';

const AS_KEY = 'notes.linkAs';
const TABS: { key: Tab; label: string; icon: 'note-text-outline' | 'alarm' | 'bell-outline' }[] = [
  { key: 'note', label: 'Notes', icon: 'note-text-outline' },
  { key: 'alarm', label: 'Alarms', icon: 'alarm' },
  { key: 'reminder', label: 'Reminders', icon: 'bell-outline' },
];

/** "7:00 AM · Daily", "9:00 PM · Sat 20 Dec", "7:00 AM · Off" */
const itemLine = (i: Item) => `${fmtTime(i.time)} · ${!i.enabled ? 'Off' : i.repeat === 'once' ? fmtDay(i.date) : repeatLabel(i)}`;

/**
 * The note's + → Link: a note (as a link in the line, or as a card), an alarm or a reminder (a
 * card), found by search or among the latest. A note with headings has › to show its parts, and a
 * part can be linked on its own. It goes in at the cursor.
 *
 * `pick`: just a note (the alarm editor's "Link a note", a task's note): no tabs, no parts.
 */
export function LinkNoteSheet({
  visible,
  noteId,
  mode = 'note',
  title,
  exclude,
  onPick,
  onCard,
  onUnlink,
  onClose,
}: {
  visible: boolean;
  /** The note being linked from (left out of the list) */
  noteId: string;
  mode?: 'note' | 'pick';
  title?: string;
  /** More notes to leave out (linked already) */
  exclude?: string[];
  onPick: (link: NoteLinkAttrs) => void;
  /** A card: a note's (Card chosen), or an alarm's or reminder's */
  onCard?: (card: LinkCardAttrs) => void;
  /** Shown first when given: takes the link off (a task's note) */
  onUnlink?: () => void;
  onClose: () => void;
}) {
  const picking = mode === 'pick';
  const [tab, setTab] = useState<Tab>('note');
  const [asCard, setAsCard] = useState(() => appStorage.getItem(AS_KEY) === 'card');
  const items = useStore((st) => st.items);
  const [query, setQuery] = useState('');
  // What is looked for, a moment after typing stops.
  const [asked, setAsked] = useState('');
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    const t = setTimeout(() => setAsked(query.trim()), query.trim() ? 200 : 0);
    return () => clearTimeout(t);
  }, [query]);

  const folders = useNotesQuery('folders', listFolders).data;
  const { data: rows } = useNotesQuery(`link-sheet:${visible ? 'open' : 'shut'}:${noteId}:${asked}:${(exclude ?? []).join(',')}`, async (db): Promise<Row[]> => {
    if (!visible) return [];
    const found: NoteItem[] = asked ? await searchNotes(db, { query: asked, sort: 'best', limit: 40 }) : await recentNotes(db, 40);
    const list = found.filter((n) => n.id !== noteId && n.folderId !== TEMPLATES_ID && !exclude?.includes(n.id)).slice(0, 30);
    const html = await notesHtml(
      db,
      list.map((n) => n.id)
    );
    return list.map((note) => ({ note, sections: sectionsOf(html.get(note.id) ?? '') }));
  });
  const folderName = useMemo(() => new Map((folders ?? []).map((f) => [f.id, f.name])), [folders]);

  // Alarms or reminders: on first, soonest first; then the ones that are off.
  const found = useMemo(() => {
    if (tab === 'note') return [];
    const q = asked.toLowerCase();
    return items
      .filter((i) => i.kind === tab && (!q || titleOf(i).toLowerCase().includes(q)))
      .sort((a, b) => (a.enabled === b.enabled ? a.date.localeCompare(b.date) || a.time - b.time : a.enabled ? -1 : 1))
      .slice(0, 60);
  }, [items, tab, asked]);

  const reset = () => {
    setQuery('');
    setAsked('');
    setOpenId(null);
    setTab('note');
  };
  const close = () => {
    reset();
    onClose();
  };

  const pickNote = (n: NoteItem) => {
    tick();
    reset();
    if (!picking && asCard && onCard) onCard({ kind: 'note', ref: n.id, label: noteName(n) });
    else onPick({ note: n.id, section: null, label: noteName(n) });
  };

  const pickItem = (i: Item) => {
    tick();
    reset();
    onCard?.({ kind: i.kind, ref: i.id, label: titleOf(i) });
  };

  const chooseAs = (card: boolean) => {
    tick();
    setAsCard(card);
    appStorage.setItem(AS_KEY, card ? 'card' : 'link');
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
    <Sheet visible={visible} onClose={close} title={title ?? 'Link'}>
      {picking || !onCard ? null : (
        <View style={s.tabs}>
          {TABS.map((t) => (
            <Chip
              key={t.key}
              small
              icon={t.icon}
              label={t.label}
              selected={tab === t.key}
              onPress={() => {
                tick();
                setTab(t.key);
                setOpenId(null);
              }}
            />
          ))}
        </View>
      )}
      <SearchField
        value={query}
        onChange={setQuery}
        placeholder={tab === 'note' ? 'Find a note' : tab === 'alarm' ? 'Find an alarm' : 'Find a reminder'}
        style={s.search}
      />
      {tab === 'note' && !picking && onCard ? (
        <View style={s.asRow}>
          <T v="foot" c={color.ink2} style={s.flex}>
            Add it as
          </T>
          <Chip small icon="link-variant" label="Link" selected={!asCard} onPress={() => chooseAs(false)} />
          <Chip small icon="card-text-outline" label="Card" selected={asCard} onPress={() => chooseAs(true)} />
        </View>
      ) : null}
      <T v="foot" c={color.ink2} style={s.hint}>
        {tab !== 'note'
          ? 'It shows as a card with its time; tap the card to open it.'
          : picking
            ? asked
              ? 'Tap a note to link it.'
              : 'Edited last. Tap a note to link it.'
            : asCard
              ? 'A card shows the note’s open tasks; tick them there.'
              : asked
                ? 'Tap a note to link it; › shows its parts.'
                : 'Edited last. Tap a note to link it; › shows its parts.'}
      </T>
      <ScrollView style={s.list} keyboardShouldPersistTaps="handled">
        {onUnlink ? (
          <Pressable
            onPress={() => {
              tick();
              reset();
              onUnlink();
            }}
            style={({ pressed }) => [s.noteMain, pressed && s.pressed]}
            accessibilityRole="button">
            <Icon name="link-variant-off" size={22} c={color.red} />
            <T v="body" c={color.red}>
              Remove the link
            </T>
          </Pressable>
        ) : null}
        {tab !== 'note'
          ? found.map((i) => (
              <Pressable
                key={i.id}
                onPress={() => pickItem(i)}
                style={({ pressed }) => [s.noteMain, pressed && s.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`Link ${titleOf(i)}, ${itemLine(i)}`}>
                <Icon name={i.kind === 'alarm' ? 'alarm' : 'bell-outline'} size={22} c={i.enabled ? (i.kind === 'alarm' ? color.ink : color.blue) : color.ink3} />
                <View style={s.flex}>
                  <T v="body" numberOfLines={1} c={i.enabled ? color.ink : color.ink2}>
                    {titleOf(i)}
                  </T>
                  <T v="foot" c={color.ink2} numberOfLines={1}>
                    {itemLine(i)}
                  </T>
                </View>
              </Pressable>
            ))
          : null}
        {tab !== 'note' && !found.length ? (
          <T v="sub" c={color.ink2} style={s.empty}>
            {asked ? `No ${tab} has “${asked}”.` : tab === 'alarm' ? 'No alarms yet.' : 'No reminders yet.'}
          </T>
        ) : null}
        {(tab === 'note' ? (rows ?? []) : []).map(({ note, sections }) => {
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
                {sections.length && !picking && !(asCard && onCard) ? (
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
        {tab === 'note' && rows && !rows.length ? (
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
  tabs: { flexDirection: 'row', gap: 8, paddingBottom: 10 },
  asRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingBottom: 6 },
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
