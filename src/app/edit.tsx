import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert,
  AppState,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type HostInstance,
  type ScrollViewInstance,
} from 'react-native';
import { ScrollView, type NativeGesture } from 'react-native-gesture-handler';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Checklist } from '../editor/Checklist';
import { withoutIndent } from '../editor/descriptionText';
import {
  EndRepeatRow,
  MissionPanel,
  missionLabel,
  RepeatRow,
  SnoozePanel,
  snoozeLabel,
  SoundPanel,
  soundLabel,
  WindowPanel,
} from '../editor/panels';
import { Calendar, EnergyPicker, TagPicker } from '../editor/pickers';
import { TimelineSlider } from '../editor/TimelineSlider';
import { TimeWheel } from '../editor/TimeWheel';
import { addDays, atTime, diffDays, minutesOf, today as todayYmd, ymd } from '../lib/dates';
import { duplicateOf, newItem } from '../lib/defaults';
import { cancelSnooze, hasEngine, loadSounds, requestNotifications, soundTitle, updateShownTasks } from '../lib/engine';
import { fmtDate, fmtDay, fmtLeft, fmtMinutes, fmtRange, fromLabel, untilLabel, windowIsOff } from '../lib/format';
import { success, tick } from '../lib/haptics';
import { effectiveDay, fromDays, nextRing, ringsLikeAlarm, rollForwardIfPast, titleOf, untilDay } from '../lib/schedule';
import { useStore, useUi } from '../lib/store';
import type { Item, Kind, Line } from '../lib/types';
import { MissionRunner } from '../missions/Missions';
import { LinkNoteSheet } from '../notes/LinkNoteSheet';
import { noteName } from '../notes/links';
import { NoteLink } from '../notes/NoteLink';
import { openNoteScreens } from '../notes/openNote';
import { notesByIds, notesWithItemCard, tickNoteTask, unlinkItemCards } from '../notes/sql';
import { changeNotes, useNotesQuery } from '../notes/store';
import { logProblem } from '../lib/problems';
import { taskWhen } from '../notes/cards';
import { NoteTaskCard } from '../tasks/NoteTaskCard';
import { tickTask } from '../tasks/tick';
import { Button, Checkbox, Divider, Row } from '../ui/controls';
import { Icon } from '../ui/Icon';
import { Popover, useAnchor } from '../ui/popups';
import { ScrollIntoViewContext, type ScrollIntoView } from '../ui/scrollIntoView';
import { T } from '../ui/Text';
import { accentFor, color, font, SIDE } from '../ui/theme';
import { PageScrollGesture, Wheel, WheelGroup, WheelLabel } from '../ui/Wheel';

type OpenKey = 'gap' | 'window' | 'mission' | 'snooze' | 'sound';

const GAPS = [...Array.from({ length: 60 }, (_, i) => i + 1), 75, 90, 120];

function nextMinute(now = Date.now()) {
  return new Date(now + 60000 - (now % 60000));
}

function cleanLines(lines: Line[]): Line[] {
  // (A text line can keep the indent a removed tick left behind; it isn't saved.)
  const out = lines.map((l) => ({
    ...l,
    text: (l.type === 'text' ? withoutIndent(l.text) : l.text).replace(/\s+$/, ''),
  }));
  while (out.length && out[out.length - 1].type === 'text' && out[out.length - 1].text === '') out.pop();
  return out.filter((l) => l.type === 'text' || l.text !== '');
}

function windowValue(item: Item, day: string): string {
  if (windowIsOff(item)) return 'Off';
  if (item.repeat === 'once') return fmtRange(addDays(day, -fromDays(item, day)), untilDay(item, day));
  const parts: string[] = [];
  if (item.from.kind !== 'none') parts.push(fromLabel(item.from));
  if (item.until.kind !== 'event') parts.push(untilLabel(item.until));
  return parts.join(' – ');
}

/** "Today, Sun 22 Nov" · "Tomorrow, Mon 23 Nov" · "Wed 25 Nov" */
function dayValue(day: string): string {
  const rel = fmtDay(day);
  return rel === 'Today' || rel === 'Tomorrow' ? `${rel}, ${fmtDate(day)}` : rel;
}

export default function EditScreen() {
  // id: edit that item; copy: start a new item from that one ("Duplicate" on Home); kind: a new alarm or reminder.
  // note + title: a new one about that note (its blue +); fromNote: opened from the note itself.
  const params = useLocalSearchParams<{
    id?: string;
    kind?: string;
    copy?: string;
    note?: string;
    title?: string;
    // task + title (+ date): a time for a single-line task on the Tasks page.
    task?: string;
    date?: string;
    fromNote?: string;
  }>();
  const insets = useSafeAreaInsets();
  const existing = useStore((s) => (params.id ? s.items.find((i) => i.id === params.id) : undefined));
  const upsert = useStore((s) => s.upsert);
  const remove = useStore((s) => s.remove);
  const sliderHint = useStore((s) => s.sliderHint);
  const markSliderUsed = useStore((s) => s.markSliderUsed);
  const showToast = useUi((s) => s.showToast);
  // The page's scroll gesture, so a finger on a wheel turns the wheel instead of scrolling the page.
  const [pageGesture, setPageGesture] = useState<NativeGesture | null>(null);
  const onPageGesture = useCallback(
    (g: NativeGesture) => setPageGesture((prev) => (prev?.handlerTag === g.handlerTag ? prev : g)),
    [],
  );

  // Bringing fields and opened rows into view, above the keyboard (Android lays the page out under it).
  const scrollRef = useRef<ScrollViewInstance | null>(null);
  const scrollY = useRef(0);
  const keyboardTop = useRef<number | null>(null);
  // Where the cursor is in a long description, while it has the cursor (see ScrollIntoView).
  const cursorAt = useRef<(() => number) | null>(null);
  const [keyboardSpace, setKeyboardSpace] = useState(0);
  const bottomInset = insets.bottom;
  const scrollIntoView = useMemo<ScrollIntoView>(() => {
    const show = (node?: HostInstance | null, at?: number) => {
      const view = scrollRef.current;
      if (!node || !view) return;
      view.measureInWindow((_vx, vy, _vw, vh) => {
        node.measureInWindow((_x, y, _w, h) => {
          // Not laid out yet: measuring now would scroll to a wrong place (the old jump to the top).
          if (h <= 0) return;
          const top = vy + 8;
          const bottom = (keyboardTop.current ?? vy + vh - bottomInset) - 16;
          let y0 = y;
          let y1 = y + h;
          if (at !== undefined && h > bottom - top) {
            // A long text: show the part around the cursor rather than its top.
            const c = y + h * Math.min(1, Math.max(0, at));
            y0 = c - 30;
            y1 = c + 12;
          }
          let delta = 0;
          if (y1 > bottom) delta = y1 - bottom;
          // Taller than the space left: show its top.
          if (y0 - delta < top) delta = y0 - top;
          if (Math.abs(delta) < 2) return;
          view.scrollTo({ y: Math.max(0, scrollY.current + delta), animated: true });
        });
      });
    };
    const showFocused = () => {
      // (The web preview has no TextInput.State.currentlyFocusedInput.)
      const focused = TextInput.State?.currentlyFocusedInput;
      if (typeof focused !== 'function') return;
      // Measured a moment later, once the new box has its final place on screen.
      setTimeout(() => show(focused() as HostInstance | null, cursorAt.current?.()), 50);
    };
    const setCursor = (where: (() => number) | null) => {
      cursorAt.current = where;
    };
    return { show, showFocused, setCursor };
  }, [bottomInset]);

  useEffect(() => {
    if (Platform.OS !== 'android') return;
    const shown = Keyboard.addListener('keyboardDidShow', (e) => {
      keyboardTop.current = e.endCoordinates.screenY;
      setKeyboardSpace(e.endCoordinates.height);
      // Once the extra space below the page exists, lift the field with the cursor above the keyboard.
      setTimeout(() => scrollIntoView.showFocused(), 60);
    });
    const hidden = Keyboard.addListener('keyboardDidHide', () => {
      keyboardTop.current = null;
      setKeyboardSpace(0);
    });
    return () => {
      shown.remove();
      hidden.remove();
    };
  }, [scrollIntoView]);

  // Refresh every minute while open, so "Today" turns into "Tomorrow" once the chosen time passes.
  const [, setClock] = useState(0);
  useEffect(() => {
    let id: ReturnType<typeof setTimeout>;
    const next = () => {
      id = setTimeout(
        () => {
          setClock((c) => c + 1);
          next();
        },
        60_000 - (Date.now() % 60_000) + 100,
      );
    };
    next();
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') setClock((c) => c + 1);
    });
    return () => {
      clearTimeout(id);
      sub.remove();
    };
  }, []);

  const [draft, setDraft] = useState<Item>(() => {
    if (existing) return rollForwardIfPast(existing);
    const source = params.copy ? useStore.getState().items.find((i) => i.id === params.copy) : undefined;
    // A copy is only saved when Save is pressed; Cancel leaves nothing behind.
    if (source) return rollForwardIfPast(duplicateOf(source));
    const fresh = newItem(params.kind === 'reminder' ? 'reminder' : 'alarm');
    if (params.note) return { ...fresh, name: (params.title ?? '').slice(0, 80), noteId: params.note };
    if (params.task) {
      const day = params.date && /^\d{4}-\d{2}-\d{2}$/.test(params.date) ? params.date : fresh.date;
      return { ...fresh, name: (params.title ?? '').slice(0, 80), taskId: params.task, date: day };
    }
    return fresh;
  });
  const [open, setOpen] = useState<OpenKey | null>(null);
  const [descriptionFocus, setDescriptionFocus] = useState(0);
  const [kindMenu, setKindMenu] = useState(false);
  const [trying, setTrying] = useState(false);
  const [, setSoundsReady] = useState(0);
  const dateAnchor = useAnchor<'date'>();
  const isNew = !existing;
  const accent = accentFor(draft.kind);

  useEffect(() => {
    loadSounds().then(() => setSoundsReady((n) => n + 1));
  }, []);

  const patch = (p: Partial<Item>) => setDraft((d) => ({ ...d, ...p }));

  // Notes linked to it: from here ("Link a note", kept on it), or by its card in a note's text.
  // Changes here are kept on Save, like everything else in the editor.
  const [pickingNote, setPickingNote] = useState(false);
  const [dropCards, setDropCards] = useState<string[]>([]);
  const cardIn = useNotesQuery(`item-cards:${draft.id}`, (db) => notesWithItemCard(db, draft.id)).data;
  const linkedIds = useMemo(
    () => [...new Set([...(draft.noteIds ?? []), ...(cardIn ?? []).filter((n) => !dropCards.includes(n))])].filter((n) => n !== draft.noteId),
    [draft.noteIds, draft.noteId, cardIn, dropCards]
  );
  const linkedRows = useNotesQuery(`linked-notes:${linkedIds.join(',')}`, (db) => notesByIds(db, linkedIds)).data ?? [];
  // A note open behind this editor is changed there only (its page would write over a change made here).
  const openBehind = new Set(openNoteScreens.values());
  // Tasks linked to it (Link → Tasks): kept on it, shown under it with a box to tick.
  const allTasks = useStore((st) => st.tasks);
  const allItems = useStore((st) => st.items);
  const linkedTasks = useMemo(() => (draft.taskIds ?? []).flatMap((tid) => allTasks.filter((t) => t.id === tid)), [draft.taskIds, allTasks]);
  // Add to Tasks: on Save, a task made from it (this alarm or reminder its time); off: that task goes.
  const [toTasks, setToTasks] = useState<boolean | null>(null);
  const inTasks = toTasks ?? !!draft.taskId;
  const unlinkTask = (taskId: string) => {
    tick();
    patch({ taskIds: (draft.taskIds ?? []).filter((t) => t !== taskId) });
  };
  const unlinkNote = (noteId: string) => {
    tick();
    if (draft.noteIds?.includes(noteId)) patch({ noteIds: draft.noteIds.filter((n) => n !== noteId) });
    if (cardIn?.includes(noteId)) setDropCards((d) => [...d, noteId]);
  };
  const tickLinked = (noteId: string, index: number, text: string) => {
    tick();
    changeNotes((db) => tickNoteTask(db, noteId, index, true))
      .then(() =>
        showToast(
          `Done · ${text || 'Task'}`,
          () => {
            changeNotes((db) => tickNoteTask(db, noteId, index, false)).catch((e) => logProblem('Unticking a task', e));
          },
          'check'
        )
      )
      .catch((e) => logProblem('Ticking a task in a note', e));
  };
  const toggle = (k: OpenKey) => {
    tick();
    setOpen((o) => (o === k ? null : k));
  };

  const now = new Date();
  // Any time can be chosen: if it has already passed today, it rings tomorrow.
  const day = effectiveDay(draft, now);
  const alarmAt = atTime(day, draft.time);
  const minAt = nextMinute();
  const rings = ringsLikeAlarm(draft);
  const today = todayYmd(now);
  const firstDay = atTime(today, draft.time).getTime() > now.getTime() ? today : addDays(today, 1);

  /** The slider moves the alarm to a moment; repeating series shift by the same number of days. */
  const setMoment = (d: Date) => {
    const at = d.getTime() < minAt.getTime() ? minAt : d;
    if (draft.repeat === 'once') {
      patch({ date: ymd(at), time: minutesOf(at) });
      return;
    }
    const delta = diffDays(day, ymd(at));
    patch({ date: addDays(draft.date, delta), time: minutesOf(at) });
  };

  const pickDate = (d: string) => {
    const endRepeat = draft.endRepeat && draft.endRepeat < d ? null : draft.endRepeat;
    patch({ date: d, endRepeat });
    setTimeout(dateAnchor.close, 160);
  };

  const setGap = (g: number) => {
    const lead = draft.lead > 0 ? Math.max(g, Math.round(draft.lead / g) * g) : 0;
    patch({ gap: g, lead });
  };

  const setKind = (k: Kind) => {
    setKindMenu(false);
    if (k !== draft.kind) {
      tick();
      patch({ kind: k });
    }
  };

  const save = () => {
    let item: Item = { ...draft, name: draft.name.trim(), lines: cleanLines(draft.lines), enabled: true };
    const noteIds = [...new Set(item.noteIds ?? [])].filter((n) => n !== item.noteId);
    const taskIds = [...new Set(item.taskIds ?? [])].filter((t) => t !== item.taskId);
    item = { ...item, noteIds, taskIds };
    if (!noteIds.length) delete item.noteIds;
    if (!taskIds.length) delete item.taskIds;
    if (item.repeat !== 'once' && item.until.kind === 'date') item = { ...item, until: { kind: 'event' } };
    if (item.repeat === 'once') item = { ...item, date: effectiveDay(item) };
    item = rollForwardIfPast(item);
    if (toTasks === true && !item.taskId) {
      const tid = useStore.getState().addQuickTask(item.name || titleOf(item), item.repeat === 'once' ? item.date : null);
      item = { ...item, taskId: tid };
    } else if (toTasks === false && item.taskId) {
      useStore.getState().removeQuickTask(item.taskId);
      item = { ...item };
      delete item.taskId;
    }
    const prev = existing;
    upsert(item);
    updateShownTasks(item);
    // Unlinked here: its cards come out of those notes' text.
    for (const n of dropCards) changeNotes((db) => unlinkItemCards(db, n, item.id)).catch((e) => logProblem('Unlinking a note', e));
    success();
    // First save is the natural moment to ask for notifications (needed for the ringing screen).
    if (hasEngine) requestNotifications().catch(() => {});
    const next = nextRing(item);
    const word = item.kind === 'alarm' ? 'Alarm' : 'Reminder';
    const when = next ? `${fmtDay(ymd(next.at))} · ${fmtLeft(next.at.getTime() - Date.now())}` : 'No upcoming rings';
    showToast(`${word} set · ${when}`, () => {
      if (prev) upsert(prev);
      else remove(item.id);
    });
    router.back();
  };

  const confirmDelete = () => {
    Alert.alert(`Delete this ${draft.kind}?`, undefined, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => {
          cancelSnooze(draft.id);
          remove(draft.id);
          router.back();
        },
      },
    ]);
  };

  const title = `${isNew ? (params.copy ? 'Copy of' : 'New') : 'Edit'} ${draft.kind}`;
  const hint = !sliderHint.alarm || !sliderHint.pre;

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} hitSlop={12} accessibilityRole="button">
          <T v="body" c={color.ink2}>
            Cancel
          </T>
        </Pressable>
        <Pressable
          onPress={() => setKindMenu(true)}
          style={s.titleBtn}
          accessibilityRole="button"
          accessibilityLabel={`${title}. Change type`}>
          {draft.kind === 'reminder' ? <Icon name="bell-outline" size={18} c={color.blue} style={s.titleIcon} /> : null}
          <T v="headline">{title}</T>
          <Icon name="menu-down" size={22} c={color.ink} />
        </Pressable>
        <Pressable onPress={save} hitSlop={12} accessibilityRole="button" style={s.saveBtn}>
          <T v="headline" c={draft.kind === 'reminder' ? color.blue : color.ink}>
            Save
          </T>
        </Pressable>
      </View>

      <KeyboardAvoidingView style={s.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <PageScrollGesture.Provider value={pageGesture}>
          <ScrollIntoViewContext.Provider value={scrollIntoView}>
            <ScrollView
              ref={scrollRef}
              style={s.flex}
              contentContainerStyle={{ paddingBottom: insets.bottom + 48 }}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
              onScroll={(e) => {
                scrollY.current = e.nativeEvent.contentOffset.y;
              }}
              scrollEventThrottle={16}
              onGestureUpdate_CAN_CAUSE_INFINITE_RERENDER={onPageGesture}>
              <View style={s.timeWrap}>
                <TimeWheel
                  minutes={draft.time}
                  onChange={(update) => setDraft((d) => ({ ...d, time: update(d.time) }))}
                  band={accent.soft}
                />
              </View>

              <Row
                label="Date"
                value={dayValue(day)}
                popup
                rowRef={dateAnchor.ref('date')}
                onPress={() => {
                  tick();
                  dateAnchor.show('date');
                }}
              />
              <Popover anchor={dateAnchor.rectFor('date')} onClose={dateAnchor.close} estimate={360}>
                <Calendar value={day} min={firstDay} onChange={pickDate} accent={accent} />
              </Popover>

              <View style={s.slider}>
                <TimelineSlider
                  alarm={alarmAt}
                  lead={draft.lead}
                  gap={draft.gap}
                  pins={draft.pins}
                  min={minAt}
                  onAlarm={setMoment}
                  onLead={(lead) => patch({ lead })}
                  onPins={(pins) => patch({ pins })}
                  showHint={hint}
                  onUsed={markSliderUsed}
                  accent={accent.main}
                  fromNow={isNew && !params.copy}
                />
              </View>

              {draft.lead > 0 ? (
                <Row label="Gap" value={fmtMinutes(draft.gap)} open={open === 'gap'} onPress={() => toggle('gap')}>
                  <WheelGroup
                    typing={{
                      slots: [{ value: GAPS.includes(draft.gap) ? draft.gap : 15, min: 1, max: 120, allowed: GAPS }],
                      onType: ([v]) => setGap(v),
                      label: 'Type the gap in minutes',
                    }}
                    onDone={() => setOpen(null)}>
                    <Wheel
                      values={GAPS}
                      value={GAPS.includes(draft.gap) ? draft.gap : 15}
                      slot={0}
                      onChange={setGap}
                      width={72}
                      align="right"
                      label="Gap"
                    />
                    <WheelLabel text="min apart" width={110} />
                  </WheelGroup>
                </Row>
              ) : (
                <Divider />
              )}

              {/* What */}
              <View style={s.block}>
                {draft.noteId ? (
                  <NoteLink
                    noteId={draft.noteId}
                    fromNote={params.fromNote === '1'}
                    from={draft.kind === 'alarm' ? 'Alarm' : 'Reminder'}
                  />
                ) : null}
                {/* A long name wraps onto more lines; Enter goes on to the description. */}
                <TextInput
                  value={draft.name}
                  onChangeText={(name) => {
                    if (!name.includes('\n')) {
                      patch({ name });
                      return;
                    }
                    // A keyboard that types Enter as a line break: go on to the description too.
                    // Pasted lines just join into one name.
                    const enter = name.length === draft.name.length + 1;
                    patch({ name: enter ? name.replace('\n', '') : name.replace(/\s*\n+\s*/g, ' ') });
                    if (enter) setDescriptionFocus((n) => n + 1);
                  }}
                  placeholder={draft.kind === 'alarm' ? 'Alarm name' : 'Reminder name'}
                  placeholderTextColor={color.ink3}
                  style={s.name}
                  multiline
                  scrollEnabled={false}
                  submitBehavior="submit"
                  returnKeyType="next"
                  onSubmitEditing={() => setDescriptionFocus((n) => n + 1)}
                  onFocus={() => scrollIntoView.showFocused()}
                  maxLength={80}
                />
                <Checklist
                  lines={draft.lines}
                  onChange={(lines) => patch({ lines })}
                  accent={accent}
                  focusRequest={descriptionFocus}
                />
              </View>
              <Divider />
              <View style={s.linked}>
                <T v="footMedium" c={color.ink2}>
                  Linked
                </T>
                {linkedRows.map((n) =>
                  n.deleted ? (
                    <View key={n.id} style={s.linkedGone}>
                      <Icon name="note-off-outline" size={18} c={color.ink2} />
                      <T v="foot" c={color.ink2} style={s.flex} numberOfLines={1}>
                        {noteName(n)} · in Recently deleted
                      </T>
                      <Pressable onPress={() => unlinkNote(n.id)} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Unlink ${noteName(n)}`}>
                        <Icon name="close" size={18} c={color.ink2} />
                      </Pressable>
                    </View>
                  ) : (
                    <NoteTaskCard
                      key={n.id}
                      note={n}
                      locked={openBehind.has(n.id)}
                      onOpen={() => router.push({ pathname: '/note', params: { id: n.id, from: draft.kind === 'alarm' ? 'Alarm' : 'Reminder' } })}
                      onTick={(index, text) => tickLinked(n.id, index, text)}
                      onRemove={() => unlinkNote(n.id)}
                      hint="Opens the note"
                    />
                  )
                )}
                {linkedTasks.map((t) => (
                  <View key={t.id} style={s.linkedTask}>
                    <Checkbox checked={t.done} onPress={() => tickTask(t.id, !t.done)} size={22} />
                    <View style={s.flex}>
                      <T v="body" c={t.done ? color.ink2 : color.ink} style={t.done ? s.struck : undefined} numberOfLines={3}>
                        {t.text || 'Task'}
                      </T>
                      {taskWhen(t, allItems) ? (
                        <T v="cap" c={color.ink2}>
                          {taskWhen(t, allItems)}
                        </T>
                      ) : null}
                    </View>
                    <Pressable onPress={() => unlinkTask(t.id)} hitSlop={12} accessibilityRole="button" accessibilityLabel={`Unlink ${t.text}`}>
                      <Icon name="close" size={18} c={color.ink2} />
                    </Pressable>
                  </View>
                ))}
                <View style={s.linkRow}>
                  <Pressable
                    onPress={() => {
                      tick();
                      setPickingNote(true);
                    }}
                    style={({ pressed }) => [s.linkAdd, pressed && s.linkPressed]}
                    accessibilityRole="button"
                    accessibilityHint="A note or a task">
                    <Icon name="link-variant" size={20} c={color.ink} />
                    <T v="body">Link</T>
                  </Pressable>
                  <Pressable
                    onPress={() => {
                      tick();
                      setToTasks(!inTasks);
                    }}
                    style={({ pressed }) => [s.linkAdd, inTasks && s.inTasks, pressed && s.linkPressed]}
                    accessibilityRole="button"
                    accessibilityState={{ selected: inTasks }}
                    accessibilityHint={inTasks ? 'Takes its task off Tasks when you save' : 'It shows on the Tasks page as a task at its time, once you save'}>
                    <Icon name={inTasks ? 'checkbox-marked' : 'checkbox-marked-outline'} size={20} c={color.ink} />
                    <T v="body">{inTasks ? 'In Tasks' : 'Add to Tasks'}</T>
                  </Pressable>
                </View>
              </View>
              <Divider />
              <View style={s.tags}>
                <TagPicker value={draft.tagId} onChange={(tagId) => patch({ tagId })} accent={accent} />
              </View>
              <Divider />
              <View style={s.energy}>
                <EnergyPicker value={draft.energy} onChange={(energy) => patch({ energy })} accent={accent} />
              </View>
              <View style={s.gapBlock} />

              {/* When it repeats */}
              <RepeatRow item={draft} onChange={patch} accent={accent} />
              {draft.repeat !== 'once' ? <EndRepeatRow item={draft} onChange={patch} accent={accent} /> : null}
              <Row
                label="Remind every day"
                value={windowValue(draft, day)}
                open={open === 'window'}
                onPress={() => toggle('window')}
                last={draft.kind === 'alarm'}>
                <WindowPanel item={draft} onChange={patch} accent={accent} />
              </Row>
              {draft.kind === 'reminder' ? (
                <Pressable
                  style={s.checkRow}
                  onPress={() => {
                    tick();
                    patch({ ringLikeAlarm: !draft.ringLikeAlarm });
                  }}
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: draft.ringLikeAlarm }}>
                  <Checkbox
                    checked={draft.ringLikeAlarm}
                    accent={accent}
                    onPress={() => {
                      tick();
                      patch({ ringLikeAlarm: !draft.ringLikeAlarm });
                    }}
                  />
                  <T v="body" style={s.checkLabel}>
                    Ring like an alarm
                  </T>
                </Pressable>
              ) : null}

              {/* How it rings */}
              {rings ? (
                <>
                  <View style={s.gapBlock} />
                  <Row
                    label="Mission"
                    value={missionLabel(draft.mission)}
                    open={open === 'mission'}
                    onPress={() => toggle('mission')}>
                    <MissionPanel
                      mission={draft.mission}
                      onChange={(mission) => patch({ mission })}
                      onTry={() => setTrying(true)}
                      accent={accent}
                    />
                  </Row>
                  <Row
                    label="Snooze"
                    value={snoozeLabel(draft.snooze)}
                    open={open === 'snooze'}
                    onPress={() => toggle('snooze')}>
                    <SnoozePanel
                      snooze={draft.snooze}
                      onChange={(snooze) => patch({ snooze })}
                      onClose={() => setOpen(null)}
                    />
                  </Row>
                  <Row
                    label="Sound"
                    value={soundLabel(draft.sound, soundTitle)}
                    open={open === 'sound'}
                    onPress={() => toggle('sound')}
                    last>
                    <SoundPanel
                      sound={draft.sound}
                      onChange={(sound) => patch({ sound })}
                      title={soundTitle}
                      accent={accent}
                    />
                  </Row>
                </>
              ) : null}

              {!isNew ? (
                <View style={s.deleteWrap}>
                  <Button label={`Delete ${draft.kind}`} kind="danger" onPress={confirmDelete} />
                </View>
              ) : null}
              {/* Room to scroll the last fields above the keyboard while it is open. */}
              {keyboardSpace ? <View style={{ height: keyboardSpace }} /> : null}
            </ScrollView>
          </ScrollIntoViewContext.Provider>
        </PageScrollGesture.Provider>
      </KeyboardAvoidingView>

      <LinkNoteSheet
        visible={pickingNote}
        noteId=""
        mode="pick"
        tabs={['note', 'task']}
        title="Link"
        exclude={[...linkedIds, ...(draft.noteId ? [draft.noteId] : []), ...openBehind]}
        excludeTasks={[...(draft.taskIds ?? []), ...(draft.taskId ? [draft.taskId] : [])]}
        onTask={(t) => {
          setPickingNote(false);
          patch({ taskIds: [...(draft.taskIds ?? []), t.id] });
        }}
        onPick={(l) => {
          setPickingNote(false);
          // Its card in that note was being taken out: it stays instead.
          if (dropCards.includes(l.note)) setDropCards((d) => d.filter((n) => n !== l.note));
          else patch({ noteIds: [...(draft.noteIds ?? []), l.note] });
        }}
        onClose={() => setPickingNote(false)}
      />
      <Modal visible={kindMenu} transparent animationType="fade" onRequestClose={() => setKindMenu(false)}>
        <Pressable style={s.menuBackdrop} onPress={() => setKindMenu(false)}>
          <View style={[s.menu, { marginTop: insets.top + 52 }]}>
            {(['alarm', 'reminder'] as Kind[]).map((k) => (
              <Pressable key={k} style={s.menuItem} onPress={() => setKind(k)} accessibilityRole="button">
                <Icon
                  name={k === 'alarm' ? 'alarm' : 'bell-outline'}
                  size={22}
                  c={k === 'alarm' ? color.ink : color.blue}
                />
                <View style={s.flex}>
                  <T v="body">{k === 'alarm' ? 'Alarm' : 'Reminder'}</T>
                  <T v="foot" c={color.ink2}>
                    {k === 'alarm' ? 'Always rings, even on silent' : 'A notification, or tick to ring'}
                  </T>
                </View>
                {draft.kind === k ? <Icon name="check" size={22} c={color.ink} /> : null}
              </Pressable>
            ))}
          </View>
        </Pressable>
      </Modal>

      <Modal visible={trying} animationType="slide" onRequestClose={() => setTrying(false)}>
        <View
          style={[
            s.tryRoot,
            { paddingTop: insets.top + 8, paddingBottom: insets.bottom + 12 },
            draft.kind === 'reminder' && s.tryReminder,
          ]}>
          <View style={s.tryHead}>
            <T v="headline" c={color.white}>
              Practice
            </T>
            <Pressable onPress={() => setTrying(false)} hitSlop={12} accessibilityLabel="Close">
              <Icon name="close" size={26} c={color.white} />
            </Pressable>
          </View>
          {trying ? (
            <MissionRunner
              mission={draft.mission}
              accent={draft.kind === 'reminder' ? color.white : color.yellow}
              onInteract={() => {}}
              onDone={() => {
                success();
                setTrying(false);
              }}
            />
          ) : null}
        </View>
      </Modal>
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  header: {
    height: 52,
    paddingHorizontal: SIDE,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  titleBtn: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 8, paddingVertical: 6 },
  titleIcon: { marginRight: 6 },
  saveBtn: { paddingLeft: 8 },
  timeWrap: { paddingTop: 4, paddingBottom: 10 },
  slider: { paddingTop: 10 },
  block: { paddingHorizontal: SIDE, paddingTop: 10, paddingBottom: 6 },
  name: {
    fontFamily: font.semibold,
    fontSize: 20,
    lineHeight: 26,
    color: color.ink,
    paddingVertical: 8,
    paddingHorizontal: 0,
    textAlignVertical: 'top',
  },
  tags: { paddingVertical: 12 },
  linked: { paddingHorizontal: SIDE, paddingTop: 12, paddingBottom: 8, gap: 10 },
  linkedGone: { flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 },
  linkedTask: { flexDirection: 'row', alignItems: 'flex-start', gap: 12, minHeight: 44, paddingVertical: 6 },
  struck: { textDecorationLine: 'line-through' },
  linkAdd: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, alignSelf: 'flex-start', paddingRight: 12, borderRadius: 22 },
  linkPressed: { opacity: 0.6 },
  linkRow: { flexDirection: 'row', alignItems: 'center', gap: 8, flexWrap: 'wrap' },
  inTasks: { backgroundColor: color.yellowSoft, paddingLeft: 12 },
  energy: { paddingHorizontal: SIDE, paddingVertical: 12 },
  gapBlock: { height: 18, backgroundColor: color.fill, marginTop: 0 },
  checkRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: SIDE, minHeight: 52, gap: 12 },
  checkLabel: { flex: 1 },
  deleteWrap: { paddingTop: 28, alignItems: 'center' },
  menuBackdrop: { flex: 1, backgroundColor: 'rgba(29,27,58,0.18)', alignItems: 'center' },
  menu: {
    width: 290,
    borderRadius: 16,
    backgroundColor: color.bg,
    paddingVertical: 6,
    elevation: 8,
    shadowColor: '#000',
    shadowOpacity: 0.15,
    shadowRadius: 16,
    shadowOffset: { width: 0, height: 6 },
  },
  menuItem: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12 },
  tryRoot: { flex: 1, backgroundColor: color.night, paddingHorizontal: SIDE },
  tryReminder: { backgroundColor: color.blueNight },
  tryHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 8 },
});
