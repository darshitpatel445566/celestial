import { router } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { Pressable, ScrollView, StyleSheet, TextInput, View, type TextInputInstance } from 'react-native';

import { Calendar } from '../editor/pickers';
import { addDays, today as todayYmd } from '../lib/dates';
import { fmtDate, fmtTime } from '../lib/format';
import { tick } from '../lib/haptics';
import { useStore, useUi } from '../lib/store';
import type { Kind, QuickTask } from '../lib/types';
import { LinkNoteSheet } from '../notes/LinkNoteSheet';
import { useQuick } from '../notes/quick';
import { noteLinkInfo, TASKS_ID } from '../notes/sql';
import { useNotesQuery } from '../notes/store';
import { Chip, Sheet } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';

/**
 * Writing a single-line task (or changing one): its words, a day (none: no day), and a time, which
 * is an alarm or reminder made in the usual editor, with the task's words as its name.
 */
export function TaskComposer({
  visible,
  editing,
  initial,
  onAdded,
  onClose,
}: {
  visible: boolean;
  editing: QuickTask | null;
  /** A new task made from something (a note's paragraph, a whole note): its words and note to start with */
  initial?: { text: string; noteId: string | null } | null;
  /** That task, once added (the box then closes) */
  onAdded?: (id: string) => void;
  onClose: () => void;
}) {
  const showToast = useUi((st) => st.showToast);
  const linked = useStore((st) => (editing ? st.items.find((i) => i.taskId === editing.id) : undefined));
  const [text, setText] = useState('');
  const [day, setDay] = useState<string | null>(null);
  const [calendar, setCalendar] = useState(false);
  const [timeKind, setTimeKind] = useState(false);
  // A note linked from the box: the task shows its name, the note shows the task.
  const [noteId, setNoteId] = useState<string | null>(null);
  const [pickingNote, setPickingNote] = useState(false);
  const noteInfo = useNotesQuery(`task-note:${noteId ?? ''}`, (db) => noteLinkInfo(db, noteId ? [noteId] : [])).data?.[0];
  const input = useRef<TextInputInstance>(null);
  // Fresh each time it opens: empty, or the task being changed.
  const [shown, setShown] = useState(false);
  if (visible !== shown) {
    setShown(visible);
    if (visible) {
      setText(editing?.text ?? initial?.text ?? '');
      setDay(editing?.day ?? null);
      setCalendar(false);
      setTimeKind(false);
      setNoteId(editing ? (editing.noteId ?? null) : (initial?.noteId ?? null));
      setPickingNote(false);
    }
  }
  const today = todayYmd();
  const tomorrow = addDays(today, 1);
  const other = day && day !== today && day !== tomorrow ? day : null;

  /** Saves the task; with a kind, then opens the alarm or reminder editor for its time. */
  const save = (kind?: Kind) => {
    const words = text.trim();
    if (!words) {
      input.current?.focus();
      return;
    }
    tick();
    const store = useStore.getState();
    let id: string;
    if (editing) {
      store.updateQuickTask(editing.id, { text: words, day, noteId });
      id = editing.id;
    } else {
      id = store.addQuickTask(words, day, noteId);
      onAdded?.(id);
    }
    setText('');
    if (kind) {
      onClose();
      router.push({ pathname: '/edit', params: { kind, task: id, title: words, ...(day ? { date: day } : {}) } });
      return;
    }
    // Editing, or a task made from something: done. Adding: the box stays open for the next one, starting blank.
    if (editing || initial) onClose();
    else {
      setDay(null);
      setCalendar(false);
      setTimeKind(false);
      setNoteId(null);
    }
  };

  const remove = () => {
    if (!editing) return;
    const store = useStore.getState();
    const task = editing;
    const item = linked;
    store.removeQuickTask(task.id);
    if (item) store.remove(item.id);
    onClose();
    showToast(
      'Task deleted',
      () => {
        useStore.setState((st) => ({ tasks: [...st.tasks, task] }));
        if (item) useStore.getState().upsert(item);
      },
      'delete-outline'
    );
  };

  return (
    // In a Modal, autoFocus can't raise the keyboard on Android; focusing once it shows can.
    <Sheet visible={visible} onClose={onClose} onShow={() => setTimeout(() => input.current?.focus(), 60)}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={s.chips}>
        <Chip small label="Today" selected={day === today} onPress={() => setDay(day === today ? null : today)} />
        <Chip small label="Tomorrow" selected={day === tomorrow} onPress={() => setDay(day === tomorrow ? null : tomorrow)} />
        <Chip small icon="calendar-blank-outline" label={other ? fmtDate(other) : 'Pick day'} selected={!!other} onPress={() => setCalendar((v) => !v)} />
        {linked ? (
          <Chip
            small
            icon={linked.kind === 'alarm' ? 'alarm' : 'bell-outline'}
            label={fmtTime(linked.time)}
            selected
            onPress={() => {
              onClose();
              router.push({ pathname: '/edit', params: { id: linked.id } });
            }}
          />
        ) : (
          <Chip small icon="clock-outline" label="Time" selected={timeKind} onPress={() => setTimeKind((v) => !v)} />
        )}
        <Chip
          small
          icon={noteId ? 'note-text-outline' : 'file-link-outline'}
          label={noteId ? (noteInfo && noteInfo.state !== 'gone' ? noteInfo.title || 'Untitled note' : 'Note') : 'Note'}
          selected={!!noteId}
          onPress={() => setPickingNote(true)}
        />
      </ScrollView>
      {calendar ? (
        <View style={s.calendar}>
          <Calendar
            value={day ?? today}
            min={today}
            onChange={(d) => {
              setDay(d);
              setCalendar(false);
            }}
          />
        </View>
      ) : null}
      {timeKind && !linked ? (
        <View style={s.kinds}>
          <T v="foot" c={color.ink2} style={s.flex}>
            Ring at a time as
          </T>
          <Chip small icon="alarm" label="Alarm" onPress={() => save('alarm')} />
          <Chip small icon="bell-outline" label="Reminder" onPress={() => save('reminder')} />
        </View>
      ) : null}
      <View style={s.inputRow}>
        <Icon name="checkbox-blank-outline" size={22} c={color.ink2} />
        <TextInput
          ref={input}
          value={text}
          onChangeText={setText}
          onSubmitEditing={() => save()}
          submitBehavior="submit"
          placeholder="Add a task"
          placeholderTextColor={color.ink3}
          returnKeyType="done"
          style={s.input}
          accessibilityLabel="Task"
        />
        <Pressable onPress={() => save()} style={s.send} hitSlop={6} accessibilityRole="button" accessibilityLabel={editing ? 'Save the task' : 'Add the task'}>
          <Icon name={editing ? 'check' : 'arrow-up'} size={22} c={color.ink} />
        </Pressable>
      </View>
      <LinkNoteSheet
        visible={pickingNote}
        noteId=""
        mode="pick"
        title="Link a note"
        exclude={noteId ? [noteId] : []}
        onPick={(l) => {
          setPickingNote(false);
          setNoteId(l.note);
          setTimeout(() => input.current?.focus(), 80);
        }}
        onUnlink={
          noteId
            ? () => {
                setPickingNote(false);
                setNoteId(null);
                setTimeout(() => input.current?.focus(), 80);
              }
            : undefined
        }
        onClose={() => {
          setPickingNote(false);
          setTimeout(() => input.current?.focus(), 80);
        }}
      />
      {editing ? (
        <Pressable onPress={remove} style={s.delete} accessibilityRole="button">
          <Icon name="delete-outline" size={20} c={color.red} />
          <T v="body" c={color.red}>
            {linked ? `Delete the task and its ${linked.kind}` : 'Delete the task'}
          </T>
        </Pressable>
      ) : null}
    </Sheet>
  );
}

/** The bottom of the Tasks tab: "Add a task…" on the left, a new task note on the right. */
export function TaskBar({ bottom, onAdd }: { bottom: number; onAdd: () => void }) {
  const warmUp = useQuick((st) => st.warmUp);
  const show = useQuick((st) => st.show);
  useEffect(() => {
    warmUp();
  }, [warmUp]);
  return (
    <View style={[s.bar, { bottom }]}>
      <Pressable
        onPress={() => {
          tick();
          onAdd();
        }}
        style={({ pressed }) => [s.barMain, pressed && s.pressed]}
        accessibilityRole="button"
        accessibilityLabel="Add a task">
        <Icon name="checkbox-blank-outline" size={20} c={color.ink2} />
        <T v="sub" c={color.ink2} style={s.flex}>
          Add a task…
        </T>
      </Pressable>
      <Pressable
        onPress={() => {
          tick();
          show(TASKS_ID, 'Tasks');
        }}
        style={({ pressed }) => [s.noteBtn, pressed && s.pressed]}
        accessibilityRole="button"
        accessibilityLabel="New task note">
        <Icon name="note-plus-outline" size={21} c={color.ink} />
      </Pressable>
    </View>
  );
}

const s = StyleSheet.create({
  flex: { flex: 1 },
  pressed: { opacity: 0.6 },
  bar: {
    position: 'absolute',
    left: 16,
    right: 20 + 60 + 10,
    height: 52,
    borderRadius: 26,
    backgroundColor: color.bg,
    borderWidth: 1,
    borderColor: color.line,
    elevation: 4,
    flexDirection: 'row',
    alignItems: 'center',
    paddingLeft: 18,
    paddingRight: 6,
  },
  barMain: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 10, alignSelf: 'stretch' },
  noteBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: color.fill, alignItems: 'center', justifyContent: 'center' },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingLeft: SIDE, paddingRight: 12, paddingTop: 4, paddingBottom: 10 },
  input: { flex: 1, fontSize: 17, color: color.ink, paddingVertical: 6 },
  // As on the quick note card.
  send: { width: 44, height: 44, borderRadius: 22, backgroundColor: color.yellow, alignItems: 'center', justifyContent: 'center' },
  chips: { paddingHorizontal: SIDE, gap: 8, paddingTop: 4, paddingBottom: 10 },
  calendar: { paddingHorizontal: SIDE, paddingBottom: 8 },
  kinds: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: SIDE, paddingBottom: 12 },
  delete: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: SIDE, paddingVertical: 12 },
});
