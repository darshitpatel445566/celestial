import { useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';

import { ymd } from '../lib/dates';
import { fmtDay, fmtTime, repeatLabel } from '../lib/format';
import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { listEntries, titleOf, type ListEntry } from '../lib/schedule';
import { appStorage } from '../lib/storage';
import { useStore } from '../lib/store';
import type { Item, QuickTask } from '../lib/types';
import { taskWhen } from './cards';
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
export type LinkTab = 'note' | 'alarm' | 'reminder' | 'task';

const AS_KEY = 'notes.linkAs';
const TAB: Record<LinkTab, { label: string; icon: 'note-text-outline' | 'alarm' | 'bell-outline' | 'checkbox-marked-outline'; find: string }> = {
  note: { label: 'Notes', icon: 'note-text-outline', find: 'Find a note' },
  alarm: { label: 'Alarms', icon: 'alarm', find: 'Find an alarm' },
  reminder: { label: 'Reminders', icon: 'bell-outline', find: 'Find a reminder' },
  task: { label: 'Tasks', icon: 'checkbox-marked-outline', find: 'Find a task' },
};

/** "Today · 7:00 AM · Daily", "Not done · 9:00 PM", "Sat 20 Dec · 9:00 PM" */
const entryLine = (e: ListEntry) =>
  [e.group === 'notdone' ? 'Not done' : e.next ? fmtDay(ymd(e.next.at)) : '', fmtTime(e.item.time), e.item.repeat === 'once' ? '' : repeatLabel(e.item)]
    .filter(Boolean)
    .join(' · ');

/**
 * The note's + → Link: a note (as a link in the line, or as a card), an alarm or a reminder (a
 * card), found by search or among the latest. A note with headings has › to show its parts, and a
 * part can be linked on its own. It goes in at the cursor.
 *
 * `pick`: what is picked is linked as it is (no Link or Card choice, no parts): a task's note, or a
 * note or task for an alarm's editor. `tabs` says what can be picked (one: no tabs shown).
 * Alarms and reminders: only those still ahead (as on the Alarms page, without Off).
 */
export function LinkNoteSheet({
  visible,
  noteId,
  mode = 'note',
  tabs,
  title,
  exclude,
  excludeTasks,
  onPick,
  onCard,
  onTask,
  onUnlink,
  onClose,
}: {
  visible: boolean;
  /** The note being linked from (left out of the list) */
  noteId: string;
  mode?: 'note' | 'pick';
  tabs?: LinkTab[];
  title?: string;
  /** More notes to leave out (linked already) */
  exclude?: string[];
  onPick: (link: NoteLinkAttrs) => void;
  /** A card: a note's (Card chosen), or an alarm's or reminder's */
  onCard?: (card: LinkCardAttrs) => void;
  /** Tasks left out (linked already) */
  excludeTasks?: string[];
  /** A task picked (the Tasks tab) */
  onTask?: (task: QuickTask) => void;
  /** Shown first when given: takes the link off (a task's note) */
  onUnlink?: () => void;
  onClose: () => void;
}) {
  const picking = mode === 'pick';
  const shownTabs: LinkTab[] = tabs ?? (picking || !onCard ? ['note'] : ['note', 'alarm', 'reminder']);
  const first = shownTabs[0] ?? 'note';
  const [tab, setTab] = useState<LinkTab>(first);
  const allTasks = useStore((st) => st.tasks);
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
  const { data: rows } = useNotesQuery(`link-sheet:${visible && tab === 'note' ? 'open' : 'shut'}:${noteId}:${asked}:${(exclude ?? []).join(',')}`, async (db): Promise<Row[]> => {
    if (!visible || tab !== 'note') return [];
    const found: NoteItem[] = asked ? await searchNotes(db, { query: asked, sort: 'best', limit: 40 }) : await recentNotes(db, 40);
    const list = found.filter((n) => n.id !== noteId && n.folderId !== TEMPLATES_ID && !exclude?.includes(n.id)).slice(0, 30);
    const html = await notesHtml(
      db,
      list.map((n) => n.id)
    );
    return list.map((note) => ({ note, sections: sectionsOf(html.get(note.id) ?? '') }));
  });
  const folderName = useMemo(() => new Map((folders ?? []).map((f) => [f.id, f.name])), [folders]);

  // Alarms or reminders still ahead, as the Alarms page lists them: Not done, then soonest first.
  const found = useMemo(() => {
    if (tab !== 'alarm' && tab !== 'reminder') return [];
    const q = asked.toLowerCase();
    return listEntries(items)
      .filter((e) => e.group !== 'off' && e.item.kind === tab && (!q || titleOf(e.item).toLowerCase().includes(q)))
      .slice(0, 60);
  }, [items, tab, asked]);

  // Tasks not done yet: those with a day first (soonest first), then the rest in your order.
  const openTasks = useMemo(() => {
    if (tab !== 'task') return [];
    const q = asked.toLowerCase();
    return allTasks
      .filter((t) => !t.done && !excludeTasks?.includes(t.id) && (!q || t.text.toLowerCase().includes(q)))
      .sort((a, b) => (a.day && b.day ? a.day.localeCompare(b.day) : a.day ? -1 : b.day ? 1 : a.order - b.order))
      .slice(0, 80);
  }, [allTasks, tab, asked, excludeTasks]);

  const reset = () => {
    setQuery('');
    setAsked('');
    setOpenId(null);
    setTab(first);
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

  const pickTask = (t: QuickTask) => {
    tick();
    reset();
    onTask?.(t);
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
      {shownTabs.length > 1 ? (
        <View style={s.tabs}>
          {shownTabs.map((k) => (
            <Chip
              key={k}
              small
              icon={TAB[k].icon}
              label={TAB[k].label}
              selected={tab === k}
              onPress={() => {
                tick();
                setTab(k);
                setOpenId(null);
              }}
            />
          ))}
        </View>
      ) : null}
      <SearchField value={query} onChange={setQuery} placeholder={TAB[tab].find} style={s.search} />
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
        {tab === 'task'
          ? picking
            ? 'Tap a task to link it.'
            : 'It shows as a card you can tick; tap it to change it.'
          : tab !== 'note'
            ? 'Only the ones still ahead. It shows as a card with its time; tap the card to open it.'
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
        {found.map((e) => (
          <Pressable
            key={e.item.id}
            onPress={() => pickItem(e.item)}
            style={({ pressed }) => [s.noteMain, pressed && s.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`Link ${titleOf(e.item)}, ${entryLine(e)}`}>
            <Icon name={e.item.kind === 'alarm' ? 'alarm' : 'bell-outline'} size={22} c={e.item.kind === 'alarm' ? color.ink : color.blue} />
            <View style={s.flex}>
              <T v="body" numberOfLines={1}>
                {titleOf(e.item)}
              </T>
              <T v="foot" c={e.group === 'notdone' ? color.red : color.ink2} numberOfLines={1}>
                {entryLine(e)}
              </T>
            </View>
          </Pressable>
        ))}
        {(tab === 'alarm' || tab === 'reminder') && !found.length ? (
          <T v="sub" c={color.ink2} style={s.empty}>
            {asked ? `No ${tab} ahead has “${asked}”.` : tab === 'alarm' ? 'No alarms ahead.' : 'No reminders ahead.'}
          </T>
        ) : null}
        {openTasks.map((t) => {
          const when = taskWhen(t, items);
          return (
            <Pressable
              key={t.id}
              onPress={() => pickTask(t)}
              style={({ pressed }) => [s.noteMain, pressed && s.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`Link ${t.text}${when ? `, ${when}` : ''}`}>
              <Icon name="checkbox-blank-outline" size={22} c={color.ink2} />
              <View style={s.flex}>
                <T v="body" numberOfLines={2}>
                  {t.text || 'Task'}
                </T>
                <T v="foot" c={when.startsWith('Overdue') ? color.red : color.ink2} numberOfLines={1}>
                  {when || 'No day'}
                </T>
              </View>
            </Pressable>
          );
        })}
        {tab === 'task' && !openTasks.length ? (
          <T v="sub" c={color.ink2} style={s.empty}>
            {asked ? `No task has “${asked}”.` : 'No open tasks.'}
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
