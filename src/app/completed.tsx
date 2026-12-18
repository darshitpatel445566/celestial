import { router } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { updateShownTasks } from '../lib/engine';
import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { titleOf } from '../lib/schedule';
import { useStore } from '../lib/store';
import { taskEntries, type TaskEntry } from '../lib/tasks';
import { noteTasks } from '../notes/noteTasks';
import { listTaskNotes, tickNoteTask } from '../notes/sql';
import { changeNotes, useNotesQuery } from '../notes/store';
import { Checkbox } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { accentFor, color, SIDE } from '../ui/theme';

/** Ticked tasks: in your Tasks notes, and in alarms and reminders (this time round). Untick to bring one back. */
export default function Completed() {
  const insets = useSafeAreaInsets();
  const items = useStore((st) => st.items);
  const toggleTask = useStore((st) => st.toggleTask);
  const quick = useStore((st) => st.tasks);
  const doneQuick = useMemo(() => quick.filter((t) => t.done).sort((a, b) => (b.doneAt ?? 0) - (a.doneAt ?? 0)), [quick]);
  const { data: notes } = useNotesQuery('task-notes', (db) => listTaskNotes(db));
  const done = useMemo(() => taskEntries(items).filter((e) => e.group === 'done'), [items]);
  const withDone = (notes ?? []).map((n) => ({ n, ticked: noteTasks(n.html).filter((t) => t.checked) })).filter((x) => x.ticked.length);

  const untickItem = (e: TaskEntry) => {
    tick();
    toggleTask(e.item.id, e.line.id, e.occurrence);
    const updated = useStore.getState().items.find((i) => i.id === e.item.id);
    if (updated) updateShownTasks(updated);
  };

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.iconBtn} hitSlop={6} accessibilityRole="button" accessibilityLabel="Back to Tasks">
          <Icon name="chevron-left" size={30} c={color.ink} />
        </Pressable>
        <T v="title">Completed</T>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
        {notes && withDone.length === 0 && done.length === 0 && doneQuick.length === 0 ? (
          <T v="sub" c={color.ink2} style={s.empty}>
            Nothing ticked yet. Tasks you tick show here, and you can untick them to bring them back.
          </T>
        ) : null}
        {doneQuick.length ? (
          <View style={s.group}>
            <View style={s.groupHead}>
              <Icon name="checkbox-marked-outline" size={18} c={color.ink2} />
              <T v="subMedium" style={s.flex}>
                Your tasks
              </T>
            </View>
            {doneQuick.map((t) => (
              <View key={t.id} style={s.row}>
                <Checkbox
                  checked
                  size={22}
                  round
                  onPress={() => {
                    tick();
                    const st = useStore.getState();
                    st.setQuickTaskDone(t.id, false);
                    // A one-time alarm or reminder made for it comes back too.
                    const item = st.items.find((i) => i.taskId === t.id);
                    if (item && item.repeat === 'once') st.setDone(item.id, item.date, false);
                  }}
                />
                <T v="body" c={color.ink2} style={[s.flex, s.strike]}>
                  {t.text}
                </T>
              </View>
            ))}
          </View>
        ) : null}
        {withDone.map(({ n, ticked }) => (
          <View key={n.id} style={s.group}>
            <Pressable
              onPress={() => router.push({ pathname: '/note', params: { id: n.id, from: 'Completed', tasks: '1' } })}
              style={s.groupHead}
              accessibilityRole="button">
              <Icon name="note-text-outline" size={18} c={color.ink2} />
              <T v="subMedium" numberOfLines={1} style={s.flex}>
                {n.title || 'Untitled'}
              </T>
              <Icon name="chevron-right" size={20} c={color.ink3} />
            </Pressable>
            {ticked.map((t) => (
              <View key={t.index} style={s.row}>
                <Checkbox
                  checked
                  size={22}
                  onPress={() => {
                    tick();
                    changeNotes((db) => tickNoteTask(db, n.id, t.index, false)).catch((e) => logProblem('Unticking a task', e));
                  }}
                />
                <T v="body" c={color.ink2} style={[s.flex, s.strike]}>
                  {t.text}
                </T>
              </View>
            ))}
          </View>
        ))}
        {done.length ? (
          <View style={s.group}>
            <View style={s.groupHead}>
              <Icon name="alarm" size={18} c={color.ink2} />
              <T v="subMedium" style={s.flex}>
                From alarms and reminders
              </T>
            </View>
            {done.map((e) => (
              <View key={e.key} style={s.row}>
                <Checkbox checked size={22} round accent={accentFor(e.item.kind)} onPress={() => untickItem(e)} />
                <View style={s.flex}>
                  <T v="body" c={color.ink2} style={s.strike}>
                    {e.line.text}
                  </T>
                  <T v="cap" c={color.ink3}>
                    {e.item.kind === 'alarm' ? 'Alarm' : 'Reminder'} · {titleOf(e.item)}
                  </T>
                </View>
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 4, minHeight: 56 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  empty: { paddingHorizontal: SIDE, paddingTop: 24 },
  group: { marginHorizontal: 12, marginTop: 12, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, borderColor: color.line, paddingHorizontal: 14, paddingBottom: 6 },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 12 },
  row: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 7 },
  strike: { textDecorationLine: 'line-through' },
});
