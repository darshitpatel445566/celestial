import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';
import { ScrollView } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { addDays, today as todayYmd } from '../lib/dates';
import { updateShownTasks } from '../lib/engine';
import { fmtDate, fmtTime } from '../lib/format';
import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { listEntries, titleOf } from '../lib/schedule';
import { useStore, useUi } from '../lib/store';
import { taskEntries, type TaskEntry } from '../lib/tasks';
import type { Item, QuickTask } from '../lib/types';
import { ensureTasksFolder, listTaskNotes, noteLinkInfo, setInTasks, setTaskColor, tickNoteTask, TASKS_ID, type TaskNote } from '../notes/sql';
import { changeNotes, useNotesQuery, useRefreshOnFocus } from '../notes/store';
import { AddButton, newNoteParams } from '../ui/AddMenu';
import { BAR_HEIGHT } from '../ui/BottomBar';
import { CARD_SWATCHES, noteCardColor } from '../notes/colors';
import { ColorPicker } from '../notes/ColorPicker';
import { Checkbox, Sheet } from '../ui/controls';
import { DragList, moved } from '../ui/DragList';
import { Icon, type IconName } from '../ui/Icon';
import { TabHeader } from '../ui/TabHeader';
import { T } from '../ui/Text';
import { accentFor, color, font, SIDE } from '../ui/theme';
import { noteTasks } from '../notes/noteTasks';
import { NoteTaskCard } from './NoteTaskCard';
import { BusyPill } from '../notes/AttachmentUi';
import { useMakingText } from '../notes/makeText';
import { RecordSheet } from '../notes/RecordSheet';
import { TaskBar, TaskComposer } from './TaskBar';
import { VOICE_TASK, voiceTask } from './voiceTask';

type Bucket = 'overdue' | 'today' | 'tomorrow' | 'week' | 'month' | 'later';
const TITLES: Record<Bucket, string> = {
  overdue: 'Overdue',
  today: 'Today',
  tomorrow: 'Tomorrow',
  week: 'This week',
  month: 'This month',
  later: 'Later',
};
/** Shown whole */
const OPEN: Bucket[] = ['overdue', 'today', 'tomorrow'];
/** This week: its first few, then More */
const WEEK_SHOWN = 4;
/** Folded until you open them */
const FOLDED: Bucket[] = ['month', 'later'];

/** Which part of the main list a day goes in. */
function bucketOf(day: string, today: string): Bucket {
  if (day < today) return 'overdue';
  if (day === today) return 'today';
  if (day === addDays(today, 1)) return 'tomorrow';
  if (day <= addDays(today, 7)) return 'week';
  if (day <= addDays(today, 31)) return 'month';
  return 'later';
}

/** A row of the main list. `minutes` null: a task of yours with no time (you order those by dragging). */
type Row =
  | { key: string; kind: 'line'; entry: TaskEntry; day: string; minutes: number }
  | { key: string; kind: 'note'; item: Item; day: string; minutes: number }
  | { key: string; kind: 'quick'; task: QuickTask; item: Item | null; day: string | null; minutes: number | null };

const byTime = (a: Row, b: Row) =>
  (a.day ?? '') === (b.day ?? '') ? (a.minutes ?? 0) - (b.minutes ?? 0) : (a.day ?? '') < (b.day ?? '') ? -1 : 1;
const byOrder = (a: QuickTask, b: QuickTask) => a.order - b.order;


/** An alarm's or reminder's label (yellow Alarm, blue Reminder, as on the Alarms page), or a note's. */
function Label({ kind, text }: { kind: 'alarm' | 'reminder' | 'note'; text: string }) {
  const icon: IconName = kind === 'alarm' ? 'alarm' : kind === 'reminder' ? 'bell-outline' : 'note-text-outline';
  const bg = kind === 'alarm' ? color.yellow : kind === 'reminder' ? color.blue : color.navy;
  const ink = kind === 'alarm' ? color.navy : '#FFFFFF';
  return (
    <View style={[s.label, { backgroundColor: bg }]}>
      <Icon name={icon} size={12} c={ink} />
      <T v="cap" c={ink} numberOfLines={1} style={s.labelText}>
        {text}
      </T>
    </View>
  );
}

/** The Tasks tab: what's due (your tasks, alarms' and reminders' checklists, notes with a reminder), then your task notes. */
export function TasksPage() {
  const insets = useSafeAreaInsets();
  const items = useStore((st) => st.items);
  const quick = useStore((st) => st.tasks);
  // A task said aloud: recording, then its words being made (the pill), then the task.
  const [saying, setSaying] = useState(false);
  const making = useMakingText(VOICE_TASK);
  // The notes your tasks link to: their names under the tasks' words (tap one to open it).
  const linkedIds = useMemo(() => [...new Set(quick.flatMap((t) => (t.noteId && !t.done ? [t.noteId] : [])))], [quick]);
  const linkedInfo = useNotesQuery(`task-notes:${linkedIds.join(',')}`, (db) => noteLinkInfo(db, linkedIds)).data;
  const noteOf = useMemo(() => new Map((linkedInfo ?? []).map((n) => [n.id, n])), [linkedInfo]);
  // Alarms and reminders linked to a task from their editor: shown under the task.
  const alarmsOf = useMemo(() => {
    const m = new Map<string, Item[]>();
    for (const i of items) for (const tid of i.taskIds ?? []) m.set(tid, [...(m.get(tid) ?? []), i]);
    return m;
  }, [items]);
  const toggleTask = useStore((st) => st.toggleTask);
  const showToast = useUi((st) => st.showToast);
  const [now, setNow] = useState(() => Date.now());
  const [opened, setOpened] = useState<Record<string, boolean>>({});
  const [composer, setComposer] = useState<{ editing: QuickTask | null } | null>(null);
  const [card, setCard] = useState<TaskNote | null>(null);
  useRefreshOnFocus();
  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
      const id = setInterval(() => setNow(Date.now()), 60_000);
      return () => clearInterval(id);
    }, [])
  );
  // The folder the task notes go to.
  useEffect(() => {
    changeNotes((db) => ensureTasksFolder(db)).catch((e) => logProblem('Making the Tasks folder', e));
  }, []);
  const { data: notes } = useNotesQuery('task-notes', (db) => listTaskNotes(db));

  const { rows, undated } = useMemo(() => {
    const date = new Date(now);
    const today = todayYmd(date);
    const out: Record<Bucket, Row[]> = { overdue: [], today: [], tomorrow: [], week: [], month: [], later: [] };
    const put = (day: string | null, r: Row) => {
      const b = day ? bucketOf(day, today) : null;
      if (b) out[b].push(r);
    };
    for (const e of taskEntries(items, date)) {
      if (e.group !== 'done' && e.day) put(e.day, { key: e.key, kind: 'line', entry: e, day: e.day, minutes: e.item.time });
    }
    // A reminder about a note puts the note on its day.
    for (const e of listEntries(items.filter((i) => i.noteId && i.enabled), date)) {
      const day = e.group === 'notdone' ? e.overdue : (e.next?.occurrence ?? null);
      if (day) put(day, { key: `note:${e.item.id}`, kind: 'note', item: e.item, day, minutes: e.item.time });
    }
    // Your tasks: a time (its alarm or reminder) puts it at that time; else on its day, or with no day.
    const none: QuickTask[] = [];
    for (const t of quick) {
      if (t.done) continue;
      const item = items.find((i) => i.taskId === t.id && i.enabled) ?? null;
      const entry = item ? listEntries([item], date)[0] : null;
      const at = entry ? (entry.group === 'notdone' ? entry.overdue : (entry.next?.occurrence ?? null)) : null;
      if (item && at) put(at, { key: `q:${t.id}`, kind: 'quick', task: t, item, day: at, minutes: item.time });
      else if (t.day) put(t.day, { key: `q:${t.id}`, kind: 'quick', task: t, item: null, day: t.day, minutes: null });
      else none.push(t);
    }
    for (const b of Object.keys(out) as Bucket[]) out[b].sort(byTime);
    return { rows: out, undated: none.sort(byOrder) };
  }, [items, quick, now]);

  const toggleLine = (e: TaskEntry) => {
    tick();
    toggleTask(e.item.id, e.line.id, e.occurrence);
    const updated = useStore.getState().items.find((i) => i.id === e.item.id);
    if (updated) updateShownTasks(updated);
  };

  /** Ticks one of your tasks; one with a time also marks its alarm or reminder done for that day. */
  const tickQuick = (task: QuickTask, item: Item | null, day: string | null) => {
    tick();
    // Its time repeats: done for this day only, it comes back for the next ring.
    const forGood = !item || item.repeat === 'once';
    const st = useStore.getState();
    if (forGood) st.setQuickTaskDone(task.id, true);
    if (item && day) st.setDone(item.id, day, true);
    showToast(
      forGood ? `Done · ${task.text}` : `Done for today · ${task.text}`,
      () => {
        const back = useStore.getState();
        if (forGood) back.setQuickTaskDone(task.id, false);
        if (item && day) back.setDone(item.id, day, false);
      },
      'check'
    );
  };

  const tickNote = (n: TaskNote, index: number, text: string) => {
    tick();
    changeNotes((db) => tickNoteTask(db, n.id, index, true))
      .then(() =>
        showToast(
          `Done · ${text}`,
          () => {
            changeNotes((db) => tickNoteTask(db, n.id, index, false)).catch((e) => logProblem('Unticking a task', e));
          },
          'check'
        )
      )
      .catch((e) => logProblem('Ticking a task in a note', e));
  };

  const takeOff = (n: TaskNote) => {
    if (n.folderId === TASKS_ID) {
      showToast('It’s in the Tasks folder: move it to another folder to take it off.', undefined, 'information-outline');
      return;
    }
    changeNotes((db) => setInTasks(db, n.id, false))
      .then(() => showToast(`Taken off Tasks · ${n.title || 'Untitled'}`, () => void changeNotes((db) => setInTasks(db, n.id, true)), 'checkbox-marked-outline'))
      .catch((e) => logProblem('Taking a note off Tasks', e));
  };

  const today = todayYmd(new Date(now));
  const when = (day: string | null, minutes: number) =>
    !day || day === today || day === addDays(today, 1) ? fmtTime(minutes) : `${fmtDate(day)} · ${fmtTime(minutes)}`;

  /** The note a task links to: its name, tap to open it (at the task's paragraph, if made from one). */
  const taskNote = (noteId: string, taskId: string) => {
    const n = noteOf.get(noteId);
    const gone = n?.state === 'gone';
    const name = !n ? 'Note' : gone ? 'Deleted note' : n.title || 'Untitled note';
    return (
      <Pressable
        onPress={
          gone
            ? undefined
            : () => router.push({ pathname: '/note', params: { id: noteId, from: 'Tasks', task: taskId, ...(n?.state === 'deleted' ? { deleted: '1' } : {}) } })
        }
        hitSlop={6}
        style={({ pressed }) => [s.taskNote, pressed && s.pressed]}
        accessibilityRole="button"
        accessibilityLabel={`Open the note ${name}`}>
        <Icon name={gone ? 'note-off-outline' : 'note-text-outline'} size={14} c={color.ink2} />
        <T v="cap" c={color.ink2} numberOfLines={1} style={s.labelText}>
          {name}
        </T>
      </Pressable>
    );
  };

  const quickRow = (t: QuickTask, item: Item | null, day: string | null, showDay = false) => (
    <View style={s.row}>
      <Checkbox checked={false} onPress={() => tickQuick(t, item, day)} size={22} round accent={item ? accentFor(item.kind) : undefined} />
      <Pressable style={s.rowText} onPress={() => setComposer({ editing: t })} accessibilityRole="button" accessibilityHint="Change or delete it. Hold to drag">
        <T v="body" numberOfLines={3}>
          {t.text}
        </T>
        {item ? (
          <Label kind={item.kind} text={when(day, item.time)} />
        ) : showDay && day ? (
          <T v="cap" c={color.ink2}>
            {fmtDate(day)}
          </T>
        ) : null}
        {t.noteId ? taskNote(t.noteId, t.id) : null}
        {(alarmsOf.get(t.id) ?? []).map((i) => (
          <Pressable
            key={i.id}
            onPress={() => router.push({ pathname: '/edit', params: { id: i.id } })}
            hitSlop={6}
            style={({ pressed }) => [s.taskNote, pressed && s.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`Open ${titleOf(i)}`}>
            <Icon name={i.kind === 'alarm' ? 'alarm' : 'bell-outline'} size={14} c={i.kind === 'alarm' ? color.ink2 : color.blue} />
            <T v="cap" c={color.ink2} numberOfLines={1} style={s.labelText}>
              {titleOf(i)} · {fmtTime(i.time)}
              {i.enabled ? '' : ' · Off'}
            </T>
          </Pressable>
        ))}
      </Pressable>
    </View>
  );

  /** Tasks of yours with no time, in your order: hold one and drag it. */
  const dragged = (list: QuickTask[]) =>
    list.length ? (
      <DragList
        items={list}
        keyOf={(t) => t.id}
        render={(t) => quickRow(t, null, t.day)}
        onMove={(from, to) => useStore.getState().orderQuickTasks(moved(list, from, to).map((t) => t.id))}
      />
    ) : null;

  const rowOf = (r: Row) =>
    r.kind === 'line' ? (
      <View key={r.key} style={s.row}>
        <Checkbox checked={false} onPress={() => toggleLine(r.entry)} size={22} round accent={accentFor(r.entry.item.kind)} />
        <Pressable
          style={s.rowText}
          onPress={() => router.push({ pathname: '/edit', params: { id: r.entry.item.id } })}
          accessibilityRole="button"
          accessibilityHint={`Opens the ${r.entry.item.kind}`}>
          <T v="body" numberOfLines={2}>
            {r.entry.line.text}
          </T>
          <Label kind={r.entry.item.kind} text={`${titleOf(r.entry.item)} · ${when(r.day, r.minutes)}`} />
        </Pressable>
      </View>
    ) : r.kind === 'note' ? (
      <Pressable
        key={r.key}
        style={s.row}
        onPress={() => r.item.noteId && router.push({ pathname: '/note', params: { id: r.item.noteId, from: 'Tasks' } })}
        accessibilityRole="button">
        <View style={s.noteIcon}>
          <Icon name="note-text-outline" size={20} c={color.ink2} />
        </View>
        <View style={s.rowText}>
          <T v="body" numberOfLines={2}>
            {titleOf(r.item)}
          </T>
          <Label kind="note" text={`Note · ${when(r.day, r.minutes)}`} />
        </View>
      </Pressable>
    ) : (
      <View key={r.key}>{quickRow(r.task, r.item, r.day, true)}</View>
    );

  const section = (b: Bucket) => {
    const list = rows[b];
    if (!list.length) return null;
    const folded = FOLDED.includes(b);
    const open = folded ? !!opened[b] : true;
    const head = (
      <View style={s.secHead}>
        <T v="subMedium" c={b === 'overdue' ? color.red : color.ink} style={[s.bold, s.flex]}>
          {TITLES[b]}
        </T>
        {folded ? <Icon name={open ? 'chevron-up' : 'chevron-down'} size={22} c={color.ink2} /> : null}
      </View>
    );
    let body: React.ReactNode;
    if (!open) body = null;
    else if (OPEN.includes(b)) {
      // The day's timed things at their times, then your tasks with no time in your order (hold to drag).
      const timed = list.filter((r) => r.minutes !== null);
      const untimed = list.flatMap((r) => (r.kind === 'quick' && r.minutes === null ? [r.task] : []));
      body = (
        <>
          {timed.map(rowOf)}
          {dragged(untimed.sort(byOrder))}
        </>
      );
    } else {
      // Day by day (each row says its day); This week shows its first few, then More.
      const byDay = list.slice().sort((x, y) => {
        const dx = x.day ?? '';
        const dy = y.day ?? '';
        if (dx !== dy) return dx < dy ? -1 : 1;
        if (x.minutes !== null && y.minutes !== null) return x.minutes - y.minutes;
        if (x.minutes !== null || y.minutes !== null) return x.minutes !== null ? -1 : 1;
        return (x.kind === 'quick' ? x.task.order : 0) - (y.kind === 'quick' ? y.task.order : 0);
      });
      const all = b !== 'week' || opened.week || byDay.length <= WEEK_SHOWN;
      body = (
        <>
          {(all ? byDay : byDay.slice(0, WEEK_SHOWN)).map(rowOf)}
          {b === 'week' && byDay.length > WEEK_SHOWN ? (
            <Pressable onPress={() => setOpened((o) => ({ ...o, week: !o.week }))} style={s.more} accessibilityRole="button">
              <T v="footMedium" c={color.ink2}>
                {opened.week ? 'Less' : 'More'}
              </T>
              <Icon name={opened.week ? 'chevron-up' : 'chevron-down'} size={18} c={color.ink2} />
            </Pressable>
          ) : null}
        </>
      );
    }
    return (
      <View key={b}>
        {folded ? (
          <Pressable onPress={() => setOpened((o) => ({ ...o, [b]: !o[b] }))} accessibilityRole="button" accessibilityState={{ expanded: open }}>
            {head}
          </Pressable>
        ) : (
          head
        )}
        {body}
      </View>
    );
  };

  // A card whose checklist is all ticked is done: it goes (and comes back with a new open item).
  const list = (notes ?? []).filter((n) => {
    const all = noteTasks(n.html);
    return !all.length || all.some((t) => !t.checked);
  });
  const columns: TaskNote[][] = [list.filter((_, i) => i % 2 === 0), list.filter((_, i) => i % 2 === 1)];
  const nothing = (Object.keys(rows) as Bucket[]).every((b) => rows[b].length === 0) && undated.length === 0;

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <TabHeader
        title="Tasks"
        actions={
          <Pressable
            onPress={() => router.push('/completed')}
            hitSlop={6}
            style={({ pressed }) => [s.iconBtn, pressed && s.pressed]}
            accessibilityRole="button"
            accessibilityLabel="Completed tasks">
            <Icon name="check-circle-outline" size={24} c={color.ink} />
          </Pressable>
        }
      />
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + BAR_HEIGHT + 96 }}>
        <View style={s.main}>
          {nothing ? (
            <T v="foot" c={color.ink2} style={s.empty}>
              Nothing due. Add a task below; checklists in your alarms and reminders, and notes with a reminder, show here by day.
            </T>
          ) : null}
          {OPEN.map(section)}
          {undated.length ? <View style={[s.undated, OPEN.some((b) => rows[b].length) && s.rule]}>{dragged(undated)}</View> : null}
          {section('week')}
          {FOLDED.map(section)}
        </View>

        {list.length ? (
          <View style={s.grid}>
            {columns.map((col, c) => (
              <View key={c} style={s.col}>
                {col.map((n) => (
                  <NoteTaskCard
                    key={n.id}
                    note={n}
                    onOpen={() => router.push({ pathname: '/note', params: { id: n.id, from: 'Tasks', tasks: '1' } })}
                    onLongPress={() => setCard(n)}
                    onTick={(index, text) => tickNote(n, index, text)}
                    hint="Opens the note at its checklist. Hold for its colour, or to take it off Tasks"
                  />
                ))}
              </View>
            ))}
          </View>
        ) : notes ? (
          <T v="foot" c={color.ink2} style={s.hint}>
            Tap “Show in Tasks” above a checklist in any note to see it here, or start a task note with the note button below.
          </T>
        ) : null}
      </ScrollView>
      <TaskBar bottom={insets.bottom + BAR_HEIGHT + 12} onAdd={() => setComposer({ editing: null })} onRecord={() => setSaying(true)} />
      {saying ? (
        <RecordSheet
          onSave={(uri, ms) => {
            setSaying(false);
            void voiceTask(uri, ms);
          }}
          onDiscard={() => setSaying(false)}
        />
      ) : null}
      {making ? <BusyPill text={making.status} /> : null}
      <AddButton
        bottom={insets.bottom + BAR_HEIGHT + 16}
        onPick={(choice) => {
          if (choice === 'reminder' || choice === 'alarm') router.push({ pathname: '/edit', params: { kind: choice } });
          else router.push({ pathname: '/note', params: { from: 'Tasks', folder: TASKS_ID, ...newNoteParams(choice) } });
        }}
      />
      <TaskComposer visible={!!composer} editing={composer?.editing ?? null} onClose={() => setComposer(null)} />
      <Sheet visible={!!card} onClose={() => setCard(null)} title={card ? card.title || 'Untitled' : ''}>
        {card ? (
          <>
            <View style={s.picker}>
              <ColorPicker
                value={noteCardColor(card.id, card.color)}
                swatches={CARD_SWATCHES}
                onChange={(hex) => {
                  const id = card.id;
                  setCard({ ...card, color: hex });
                  changeNotes((db) => setTaskColor(db, id, hex)).catch((e) => logProblem('Colouring a task card', e));
                }}
              />
            </View>
            <Pressable
              onPress={() => {
                const n = card;
                setCard(null);
                takeOff(n);
              }}
              style={({ pressed }) => [s.sheetRow, pressed && s.pressed]}
              accessibilityRole="button">
              <Icon name="checkbox-blank-off-outline" size={22} c={color.ink} />
              <T v="body">Take it off Tasks</T>
            </Pressable>
          </>
        ) : null}
      </Sheet>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.6 },
  main: {
    marginHorizontal: 12,
    marginTop: 4,
    paddingHorizontal: 14,
    paddingTop: 4,
    paddingBottom: 10,
    borderRadius: 16,
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    backgroundColor: color.bg,
  },
  empty: { paddingTop: 10 },
  secHead: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 12, paddingBottom: 2 },
  bold: { fontFamily: font.semibold },
  picker: { paddingHorizontal: SIDE, paddingBottom: 8 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: SIDE, minHeight: 52 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 8, backgroundColor: color.bg },
  rowText: { flex: 1, gap: 4, alignItems: 'flex-start' },
  noteIcon: { width: 22, alignItems: 'center', paddingTop: 1 },
  label: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, height: 20, borderRadius: 6, maxWidth: '100%' },
  labelText: { flexShrink: 1 },
  taskNote: { flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%', paddingVertical: 2 },
  undated: { paddingTop: 6 },
  rule: { marginTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  more: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingVertical: 8 },
  grid: { flexDirection: 'row', gap: 10, paddingHorizontal: 12, marginTop: 14 },
  col: { flex: 1, gap: 10 },
  hint: { paddingHorizontal: SIDE, paddingTop: 18 },
});
