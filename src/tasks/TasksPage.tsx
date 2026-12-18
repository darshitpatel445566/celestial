import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { addDays, today as todayYmd } from '../lib/dates';
import { updateShownTasks } from '../lib/engine';
import { fmtDate, fmtTime } from '../lib/format';
import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { listEntries, titleOf } from '../lib/schedule';
import { useStore, useUi } from '../lib/store';
import { taskEntries, type TaskEntry } from '../lib/tasks';
import type { Item } from '../lib/types';
import { noteTasks } from '../notes/noteTasks';
import { QuickPill } from '../notes/QuickNote';
import { ensureTasksFolder, listTaskNotes, setInTasks, tickNoteTask, TASKS_ID, type TaskNote } from '../notes/sql';
import { changeNotes, useNotesQuery, useRefreshOnFocus } from '../notes/store';
import { AddButton, newNoteParams } from '../ui/AddMenu';
import { BAR_HEIGHT } from '../ui/BottomBar';
import { Checkbox } from '../ui/controls';
import { Icon, type IconName } from '../ui/Icon';
import { TabHeader } from '../ui/TabHeader';
import { T } from '../ui/Text';
import { accentFor, color, SIDE } from '../ui/theme';

type Bucket = 'overdue' | 'today' | 'tomorrow' | 'week' | 'month';
const TITLES: Record<Bucket, string> = { overdue: 'Overdue', today: 'Today', tomorrow: 'Tomorrow', week: 'This week', month: 'This month' };
const OPEN: Bucket[] = ['overdue', 'today', 'tomorrow'];
const LATER: Bucket[] = ['week', 'month'];

/** Which part of the main list a day goes in; past a month it waits until it gets close. */
function bucketOf(day: string, today: string): Bucket | null {
  if (day < today) return 'overdue';
  if (day === today) return 'today';
  if (day === addDays(today, 1)) return 'tomorrow';
  if (day <= addDays(today, 7)) return 'week';
  if (day <= addDays(today, 31)) return 'month';
  return null;
}

type Row =
  | { key: string; kind: 'task'; entry: TaskEntry; day: string; minutes: number }
  | { key: string; kind: 'note'; item: Item; day: string; minutes: number };

/** An alarm's or reminder's label: Alarm in yellow, Reminder in blue (as on the Alarms page), or a note's. */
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

/** The Tasks tab: what's due from alarms, reminders and notes with reminders, then your task notes as cards. */
export function TasksPage() {
  const insets = useSafeAreaInsets();
  const items = useStore((st) => st.items);
  const toggleTask = useStore((st) => st.toggleTask);
  const showToast = useUi((st) => st.showToast);
  const [now, setNow] = useState(() => Date.now());
  const [later, setLater] = useState(false);
  useRefreshOnFocus();
  useFocusEffect(
    useCallback(() => {
      setNow(Date.now());
      const id = setInterval(() => setNow(Date.now()), 60_000);
      return () => clearInterval(id);
    }, [])
  );
  // The folder the quick note below writes to.
  useEffect(() => {
    changeNotes((db) => ensureTasksFolder(db)).catch((e) => logProblem('Making the Tasks folder', e));
  }, []);
  const { data: notes } = useNotesQuery('task-notes', (db) => listTaskNotes(db));

  const rows = useMemo(() => {
    const today = todayYmd(new Date(now));
    const out: Record<Bucket, Row[]> = { overdue: [], today: [], tomorrow: [], week: [], month: [] };
    for (const e of taskEntries(items, new Date(now))) {
      if (e.group === 'done' || !e.day) continue;
      const b = bucketOf(e.day, today);
      if (b) out[b].push({ key: e.key, kind: 'task', entry: e, day: e.day, minutes: e.item.time });
    }
    // A reminder about a note puts the note on its day.
    for (const e of listEntries(items.filter((i) => i.noteId && i.enabled), new Date(now))) {
      const day = e.group === 'notdone' ? e.overdue : (e.next?.occurrence ?? null);
      const b = day ? bucketOf(day, today) : null;
      if (b && day) out[b].push({ key: `note:${e.item.id}`, kind: 'note', item: e.item, day, minutes: e.item.time });
    }
    for (const b of Object.keys(out) as Bucket[]) out[b].sort((x, y) => (x.day === y.day ? x.minutes - y.minutes : x.day < y.day ? -1 : 1));
    return out;
  }, [items, now]);

  const toggle = (e: TaskEntry) => {
    tick();
    toggleTask(e.item.id, e.line.id, e.occurrence);
    const updated = useStore.getState().items.find((i) => i.id === e.item.id);
    if (updated) updateShownTasks(updated);
  };

  const tickNote = (n: TaskNote, index: number, text: string) => {
    tick();
    changeNotes((db) => tickNoteTask(db, n.id, index, true))
      .then(() =>
        showToast(`Done · ${text}`, () => {
          changeNotes((db) => tickNoteTask(db, n.id, index, false)).catch((e) => logProblem('Unticking a task', e));
        }, 'check')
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
  const when = (r: Row) => (r.day === today || r.day === addDays(today, 1) ? fmtTime(r.minutes) : `${fmtDate(r.day)} · ${fmtTime(r.minutes)}`);
  const laterCount = LATER.reduce((n, b) => n + rows[b].length, 0);
  const nothing = OPEN.every((b) => rows[b].length === 0) && laterCount === 0;

  const section = (b: Bucket) =>
    rows[b].length ? (
      <View key={b}>
        <View style={s.secHead}>
          <T v="footMedium" c={b === 'overdue' ? color.red : color.ink2}>
            {TITLES[b]}
          </T>
          <T v="cap" c={b === 'overdue' ? color.red : color.ink3} tabular>
            {rows[b].length}
          </T>
        </View>
        {rows[b].map((r) =>
          r.kind === 'task' ? (
            <View key={r.key} style={s.row}>
              <Checkbox checked={false} onPress={() => toggle(r.entry)} size={22} round accent={accentFor(r.entry.item.kind)} />
              <Pressable
                style={s.rowText}
                onPress={() => router.push({ pathname: '/edit', params: { id: r.entry.item.id } })}
                accessibilityRole="button"
                accessibilityHint={`Opens the ${r.entry.item.kind}`}>
                <T v="body" numberOfLines={2}>
                  {r.entry.line.text}
                </T>
                <Label kind={r.entry.item.kind} text={`${titleOf(r.entry.item)} · ${when(r)}`} />
              </Pressable>
            </View>
          ) : (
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
                <Label kind="note" text={`Note · ${when(r)}`} />
              </View>
            </Pressable>
          )
        )}
      </View>
    ) : null;

  const list = notes ?? [];
  const columns: TaskNote[][] = [list.filter((_, i) => i % 2 === 0), list.filter((_, i) => i % 2 === 1)];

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
            <T v="foot" c={color.ink2}>
              Nothing due. Checklists in your alarms and reminders, and notes with a reminder, show here by day.
            </T>
          ) : null}
          {OPEN.map(section)}
          {laterCount ? (
            <Pressable onPress={() => setLater((v) => !v)} style={s.fold} accessibilityRole="button" accessibilityState={{ expanded: later }}>
              <T v="foot" c={color.ink2} style={s.flex}>
                {LATER.filter((b) => rows[b].length)
                  .map((b) => `${TITLES[b]} · ${rows[b].length}`)
                  .join('   ')}
              </T>
              <Icon name={later ? 'chevron-up' : 'chevron-down'} size={22} c={color.ink2} />
            </Pressable>
          ) : null}
          {later ? LATER.map(section) : null}
        </View>

        {list.length ? (
          <View style={s.grid}>
            {columns.map((col, c) => (
              <View key={c} style={s.col}>
                {col.map((n) => {
                  const all = noteTasks(n.html);
                  const open = all.filter((t) => !t.checked);
                  return (
                    <Pressable
                      key={n.id}
                      onPress={() => router.push({ pathname: '/note', params: { id: n.id, from: 'Tasks', tasks: '1' } })}
                      onLongPress={() => takeOff(n)}
                      style={({ pressed }) => [s.card, pressed && s.pressed]}
                      accessibilityRole="button"
                      accessibilityHint="Opens the note at its checklist. Hold to take it off Tasks">
                      <T v="subMedium" numberOfLines={2}>
                        {n.title || 'Untitled'}
                      </T>
                      {open.slice(0, 3).map((t) => (
                        <View key={t.index} style={s.cardItem}>
                          <Checkbox checked={false} onPress={() => tickNote(n, t.index, t.text)} size={20} />
                          <T v="foot" numberOfLines={2} style={s.flex}>
                            {t.text || ' '}
                          </T>
                        </View>
                      ))}
                      {open.length > 3 ? (
                        <T v="cap" c={color.ink2}>
                          + {open.length - 3} more
                        </T>
                      ) : null}
                      {all.length === 0 ? (
                        <T v="foot" c={color.ink2} numberOfLines={3}>
                          {n.text}
                        </T>
                      ) : open.length === 0 ? (
                        <T v="foot" c={color.ink2}>
                          All done
                        </T>
                      ) : null}
                    </Pressable>
                  );
                })}
              </View>
            ))}
          </View>
        ) : notes ? (
          <T v="foot" c={color.ink2} style={s.hint}>
            Tap “Show in Tasks” above a checklist in any note to see it here, or write a quick note below: it goes to the Tasks folder.
          </T>
        ) : null}
      </ScrollView>
      <QuickPill bottom={insets.bottom + BAR_HEIGHT + 12} folderId={TASKS_ID} from="Tasks" />
      <AddButton
        bottom={insets.bottom + BAR_HEIGHT + 16}
        onPick={(choice) => {
          if (choice === 'reminder' || choice === 'alarm') router.push({ pathname: '/edit', params: { kind: choice } });
          else router.push({ pathname: '/note', params: { from: 'Tasks', folder: TASKS_ID, ...newNoteParams(choice) } });
        }}
      />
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
  secHead: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingTop: 12, paddingBottom: 2 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 8 },
  rowText: { flex: 1, gap: 4, alignItems: 'flex-start' },
  noteIcon: { width: 22, alignItems: 'center', paddingTop: 1 },
  label: { flexDirection: 'row', alignItems: 'center', gap: 3, paddingHorizontal: 6, height: 20, borderRadius: 6, maxWidth: '100%' },
  labelText: { flexShrink: 1 },
  fold: { flexDirection: 'row', alignItems: 'center', marginTop: 10, paddingTop: 10, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  grid: { flexDirection: 'row', gap: 10, paddingHorizontal: 12, marginTop: 14 },
  col: { flex: 1, gap: 10 },
  card: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, backgroundColor: color.bg, padding: 12, gap: 6 },
  cardItem: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  hint: { paddingHorizontal: SIDE, paddingTop: 18 },
});
