import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  AppState,
  BackHandler,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
  type ScrollViewInstance,
} from 'react-native';
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { NativeTrigger, RingState } from '../../modules/celestial-alarm';
import { atTime, diffDays, minutesOf, today as todayYmd } from '../lib/dates';
import {
  addRingEndListener,
  addRingListener,
  cancelSnooze,
  getRingState,
  releaseLockScreen,
  setMissionMode,
  snooze,
  stopRinging,
  syncSchedule,
  updateShownTasks,
} from '../lib/engine';
import { fmtDate, fmtLeft, fmtTime } from '../lib/format';
import { success, tick } from '../lib/haptics';
import { currentOccurrence, tasksOf, titleOf, tracksDone } from '../lib/schedule';
import { useStore, useUi } from '../lib/store';
import type { Item, Line } from '../lib/types';
import { MissionRunner } from '../missions/Missions';
import { Icon, MISSION_ICONS, type IconName } from '../ui/Icon';
import { stopReading } from '../ui/ReadAloud';
import { SlideToConfirm } from '../ui/SlideToConfirm';
import { T } from '../ui/Text';
import { color, font } from '../ui/theme';

type Stage = 'ring' | 'mission' | 'snoozed';

/** Web preview only: pretend a saved item is ringing ("main", "pre:<id>"…), to check the design without a phone. */
function webDemoState(param?: string): RingState | null {
  if (Platform.OS !== 'web' || !param) return null;
  const [demo, id] = param.split(':');
  const items = useStore.getState().items;
  const item = (id && items.find((i) => i.id === id)) || items[0];
  if (!item) return null;
  const pre = demo === 'pre';
  return {
    ringing: true,
    snoozed: false,
    snoozeCount: 0,
    snoozedUntil: 0,
    startedAt: Date.now(),
    missionMode: false,
    serviceAlive: true,
    trigger: {
      id: 'demo',
      alarmId: item.id,
      kind: pre ? 'pre' : demo === 'window' ? 'window' : 'main',
      style: pre ? 'pre' : 'ring',
      wall: '',
      at: Date.now(),
      title: item.name,
      body: '',
      sound: item.sound.main,
      rising: true,
      vibrate: true,
      ringMinutes: 10,
      snoozeMinutes: item.snooze.minutes,
      snoozeLimit: item.snooze.times,
      occurrence: demo === 'window' ? '2026-11-15' : item.date,
      last: demo === 'window',
      itemKind: item.kind,
    },
  };
}

/** Quiet while solving a mission; the full ring returns after this long without a touch. */
const MISSION_IDLE_MS = 10_000;
/** Quiet while reading the tasks; the full ring returns after a minute without a touch. */
const TASKS_IDLE_MS = 60_000;
const move = LinearTransition.duration(240);
/** Snooze, Mark done and Slide to stop: 1.25 times the old 64. */
const BUTTON = 80;

/** Alarms ring on near-black night with yellow; reminders on royal blue with white. */
type Look = {
  bg: string;
  /** Tag, time line, slide handle, Mark done */
  accent: string;
  /** Text and ticks on the accent colour */
  on: string;
  /** Snooze and the slide bar */
  button: string;
  /** Description */
  text: string;
  /** Tasks pill outline */
  outline: string;
  icon: IconName;
};

const ALARM_LOOK: Look = {
  bg: color.night,
  accent: color.yellow,
  on: color.ink,
  button: 'rgba(255,255,255,0.10)',
  text: 'rgba(255,255,255,0.78)',
  outline: 'rgba(255,255,255,0.28)',
  icon: 'clock-outline',
};
const REMINDER_LOOK: Look = {
  bg: color.blueNight,
  accent: color.white,
  on: color.blueNight,
  button: 'rgba(255,255,255,0.14)',
  text: 'rgba(255,255,255,0.8)',
  outline: 'rgba(255,255,255,0.4)',
  icon: 'bell-outline',
};
const DIM = 'rgba(255,255,255,0.66)';
const OVERDUE = '#FFB3B5';

/** Opens over the lock screen while an alarm, reminder or pre-alarm rings. */
export default function RingScreen() {
  const params = useLocalSearchParams<{ demo?: string }>();
  const insets = useSafeAreaInsets();
  // Short screens get smaller titles so the words under them still fit.
  const short = useWindowDimensions().height < 720;
  const items = useStore((s) => s.items);
  const toggleTask = useStore((s) => s.toggleTask);
  const setDone = useStore((s) => s.setDone);
  const showToast = useUi((s) => s.showToast);

  const [state, setState] = useState<RingState | null>(() => getRingState() ?? webDemoState(params.demo));
  // The last thing that rang stays on screen (colours, title) while "Snoozed" shows, even after the phone forgets it.
  const [trigger, setTrigger] = useState<NativeTrigger | null>(() => state?.trigger ?? null);
  const [stage, setStage] = useState<Stage>('ring');
  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [loud, setLoud] = useState(false);
  const [snoozedUntil, setSnoozedUntil] = useState(0);
  const [doneAfterMission, setDoneAfterMission] = useState(false);
  const lastTouch = useRef(0);
  const leaving = useRef(false);
  const scroll = useRef<ScrollViewInstance>(null);
  const tasksY = useRef(0);

  const item: Item | undefined = items.find((i) => i.id === trigger?.alarmId);
  const ringing = !!state?.ringing;
  const isPre = trigger?.style === 'pre';
  const isReminder = (item?.kind ?? trigger?.itemKind) === 'reminder';
  const look = isReminder ? REMINDER_LOOK : ALARM_LOOK;
  const occurrence = trigger?.occurrence ?? (item ? currentOccurrence(item) : null);
  const tasks = item ? tasksOf(item, occurrence) : [];
  const notes = item ? item.lines.filter((l) => l.type === 'text' && l.text.trim()) : [];
  const hasMission = !isPre && !!item && item.mission.type !== 'none';
  // Reminders, alarms that ring until done, and any pre-alarm (done early: the rest of its rings don't come).
  const canMarkDone = !!item && !!occurrence && (tracksDone(item) || trigger?.style === 'pre');

  const refresh = useCallback((st: RingState | null) => {
    setState(st);
    if (st?.trigger) setTrigger(st.trigger);
  }, []);

  const leave = useCallback(() => {
    if (leaving.current) return;
    leaving.current = true;
    releaseLockScreen(true);
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, []);

  // An alarm outranks Read aloud: reading stops when it rings.
  useEffect(() => {
    stopReading();
  }, []);

  // Nothing ringing: go home (back to the tabs when they're underneath, so they stay as they were).
  useEffect(() => {
    if (!ringing && stage === 'ring' && !leaving.current) {
      leaving.current = true;
      releaseLockScreen(false);
      if (router.canGoBack()) router.back();
      else router.replace('/');
    }
  }, [ringing, stage]);

  // Clock + refresh while open.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 5000);
    const sub = AppState.addEventListener('change', (st) => {
      if (st === 'active') refresh(getRingState());
    });
    return () => {
      clearInterval(id);
      sub.remove();
    };
  }, [refresh]);

  // Snoozed or stopped from the notification, timed out, or auto-snoozed while the screen is open.
  useEffect(
    () =>
      addRingEndListener((reason, until) => {
        if (leaving.current) return;
        if (reason === 'autoSnooze' || reason === 'snooze') {
          const st = getRingState();
          if (st) refresh(st);
          setSnoozedUntil(until || st?.snoozedUntil || 0);
          setOpen(false);
          setStage('snoozed');
        } else {
          // Stopped, dismissed, or a pre-alarm that finished on its own after a minute.
          leave();
        }
      }),
    [leave, refresh],
  );

  // Another alarm starts while this screen is still showing (e.g. one that was waiting its turn).
  useEffect(
    () =>
      addRingListener(() => {
        if (leaving.current) return;
        const st = getRingState();
        if (!st?.ringing) return;
        refresh(st);
        setOpen(false);
        setLoud(false);
        setDoneAfterMission(false);
        setStage('ring');
      }),
    [refresh],
  );

  // The back button must not silence an alarm.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => stage === 'ring' || stage === 'mission');
    return () => sub.remove();
  }, [stage]);

  // Mission or open task list: the alarm goes quiet; without a touch for a while it rings fully again.
  const quiet = stage === 'mission' || (stage === 'ring' && open && ringing);
  useEffect(() => {
    if (!quiet) return;
    const idle = stage === 'mission' ? MISSION_IDLE_MS : TASKS_IDLE_MS;
    setMissionMode(true);
    lastTouch.current = Date.now();
    const id = setInterval(() => {
      if (Date.now() - lastTouch.current > idle) {
        setLoud((was) => {
          if (!was) setMissionMode(false);
          return true;
        });
      }
    }, 1000);
    return () => clearInterval(id);
  }, [quiet, stage]);

  const interact = () => {
    lastTouch.current = Date.now();
    if (loud) {
      setLoud(false);
      setMissionMode(true);
    }
  };

  const onSnooze = () => {
    tick();
    const minutes = trigger?.snoozeMinutes || 10;
    if (snooze()) {
      const st = getRingState();
      if (st) refresh(st);
      setSnoozedUntil(st?.snoozed && st.snoozedUntil ? st.snoozedUntil : Date.now() + minutes * 60000);
      setOpen(false);
      setStage('snoozed');
    }
  };

  const finish = () => {
    stopRinging();
    success();
    leave();
  };

  const markDone = () => {
    if (!item || !occurrence) return;
    stopRinging();
    setDone(item.id, occurrence, true);
    // Done means done: a snoozed pre-alarm of this one must not ring later.
    cancelSnooze(item.id);
    syncSchedule(useStore.getState().items);
    success();
    const id = item.id;
    showToast(`Marked done · ${titleOf(item)}`, () => setDone(id, occurrence, false));
    leave();
  };

  const onSlide = () => {
    if (hasMission) {
      setOpen(false);
      setLoud(false);
      setStage('mission');
    } else finish();
  };

  const onMarkDone = () => {
    if (hasMission) {
      // The mission still has to be solved; done is recorded when it is.
      tick();
      setDoneAfterMission(true);
      setOpen(false);
      setLoud(false);
      setStage('mission');
    } else markDone();
  };

  const toggleTasks = () => {
    tick();
    if (open) {
      setOpen(false);
      setLoud(false);
      // Folded again: it rings fully.
      if (ringing) setMissionMode(false);
      return;
    }
    setOpen(true);
    // Bring the list into view when the description above it is long.
    setTimeout(() => scroll.current?.scrollTo({ y: Math.max(0, tasksY.current - 8), animated: true }), 90);
  };

  const onToggleTask = (lineId: string) => {
    if (!item) return;
    tick();
    toggleTask(item.id, lineId, occurrence);
    const updated = useStore.getState().items.find((i) => i.id === item.id);
    if (updated) updateShownTasks(updated);
  };

  useEffect(() => {
    if (stage !== 'snoozed') return;
    const id = setTimeout(leave, 2200);
    return () => clearTimeout(id);
  }, [stage, leave]);

  const snoozesLeft = trigger ? Math.max(0, trigger.snoozeLimit - (state?.snoozeCount ?? 0)) : 0;
  const nowMin = minutesOf(new Date(now));
  const title = item ? titleOf(item) : trigger?.title || (isReminder ? 'Reminder' : 'Alarm');
  // Pre-alarms can always be snoozed; they never use up the alarm's own snoozes.
  const canSnooze = isPre || snoozesLeft > 0;
  const snoozeMin = trigger?.snoozeMinutes || 10;
  const preSnoozed = isPre && !!trigger?.id.includes(':presnooze:');
  const tagLabel = isPre ? (isReminder ? 'Pre-reminder' : 'Pre-alarm') : isReminder ? 'Reminder' : 'Alarm';

  // A small line under the tag: snoozes so far, and whether it is quiet while the tasks are open.
  const status = [
    preSnoozed ? 'Snoozed' : !isPre && state && state.snoozeCount > 0 ? `Snoozed ${state.snoozeCount}×` : '',
    open && ringing ? (loud ? 'Ringing again' : 'Quiet while you read') : '',
  ]
    .filter(Boolean)
    .join(' · ');

  const actions = (
    <View style={s.actions}>
      {canSnooze || canMarkDone ? (
        <View style={s.row}>
          {canSnooze ? (
            <Pressable
              onPress={onSnooze}
              style={({ pressed }) => [s.capsule, { backgroundColor: look.button }, pressed && s.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`Snooze ${snoozeMin} minutes`}>
              <T v="headline" c={color.white}>
                Snooze {snoozeMin} min
              </T>
              {isPre ? null : (
                <T v="foot" c={DIM}>
                  {snoozesLeft} left
                </T>
              )}
            </Pressable>
          ) : null}
          {canMarkDone ? (
            <Pressable
              onPress={onMarkDone}
              style={({ pressed }) => [s.capsule, s.capsuleRow, { backgroundColor: look.accent }, pressed && s.pressed]}
              accessibilityRole="button">
              <Icon name="check" size={22} c={look.on} />
              <T v="headline" c={look.on}>
                Mark done
              </T>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <SlideToConfirm
        label={isPre ? 'Slide to dismiss' : 'Slide to stop'}
        onConfirm={onSlide}
        knob={look.accent}
        iconColor={look.on}
        track={look.button}
        height={BUTTON}
        centerLabel
        knobIcon={
          hasMission && item ? MISSION_ICONS[item.mission.type as 'maths' | 'tiles' | 'typing'] : 'chevron-double-right'
        }
      />
    </View>
  );

  return (
    <View
      style={[s.root, { backgroundColor: look.bg, paddingTop: insets.top + 20, paddingBottom: insets.bottom + 20 }]}>
      <StatusBar style="light" />
      {stage === 'ring' ? (
        <View style={s.flex} onTouchStart={open ? interact : undefined}>
          <View style={s.top}>
            <Image source={require('../../assets/images/mark-on-dark.png')} style={s.logo} contentFit="contain" />
            <Tag label={tagLabel} icon={look.icon} look={look} outline={isPre} />
            {status ? (
              <T v="foot" c={DIM}>
                {status}
              </T>
            ) : null}
          </View>
          <View style={s.middle}>
            <Animated.View layout={move} style={s.group}>
              <TimeLine trigger={trigger} item={item} now={now} nowMin={nowMin} look={look} />
              <T
                v="title"
                c={color.white}
                style={[s.title, titleSize(title, short)]}
                // With the tasks open the title gives them room.
                numberOfLines={open ? 2 : 4}
                adjustsFontSizeToFit
                minimumFontScale={0.7}>
                {title}
              </T>
              <ScrollView ref={scroll} style={s.scroll} contentContainerStyle={s.scrollIn}>
                {notes.length > 0 ? (
                  <View style={s.notes}>
                    {notes.map((l) => (
                      <T key={l.id} v="body" c={look.text} style={s.note}>
                        {l.text}
                      </T>
                    ))}
                  </View>
                ) : null}
                {tasks.length > 0 ? (
                  <View style={s.tasksArea} onLayout={(e) => (tasksY.current = e.nativeEvent.layout.y)}>
                    <Pressable
                      onPress={toggleTasks}
                      style={({ pressed }) => [s.pill, { borderColor: look.outline }, pressed && s.pressed]}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: open }}
                      accessibilityHint={open ? undefined : 'Quiets the alarm while you read'}>
                      <T v="subMedium" c={color.white}>
                        {open ? 'Hide tasks' : `${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`}
                      </T>
                      <Icon name={open ? 'chevron-up' : 'chevron-down'} size={18} c={color.white} />
                    </Pressable>
                    {open ? (
                      <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(140)} style={s.list}>
                        {tasks.map((l) => (
                          <TaskRow key={l.id} line={l} look={look} onToggle={() => onToggleTask(l.id)} />
                        ))}
                      </Animated.View>
                    ) : null}
                  </View>
                ) : null}
              </ScrollView>
            </Animated.View>
          </View>
          {actions}
        </View>
      ) : null}

      {stage === 'mission' && item ? (
        <View style={s.flex} onTouchStart={interact}>
          <View style={s.missionHead}>
            <T v="headline" c={color.white}>
              {loud ? 'Still there? Keep going' : doneAfterMission ? 'Solve to mark done' : 'Solve to stop'}
            </T>
            {snoozesLeft > 0 ? (
              <Pressable onPress={onSnooze} hitSlop={10} accessibilityRole="button">
                <T v="subMedium" c={look.accent}>
                  Snooze
                </T>
              </Pressable>
            ) : null}
          </View>
          <MissionRunner
            mission={item.mission}
            accent={look.accent}
            onInteract={interact}
            onDone={doneAfterMission ? markDone : finish}
          />
        </View>
      ) : null}

      {stage === 'snoozed' ? (
        <View style={[s.flex, s.center]}>
          <Icon name="sleep" size={40} c={look.accent} />
          <T v="title" c={color.white} style={s.snoozedTitle}>
            Snoozed
          </T>
          <T v="callout" c={DIM}>
            Rings again at {fmtTime(minutesOf(new Date(snoozedUntil || now)))}
          </T>
        </View>
      ) : null}
    </View>
  );
}

/** "Alarm" with a clock, "Reminder" with a bell; pre-alarms get the same tag as an outline only. */
function Tag({ label, icon, look, outline }: { label: string; icon: IconName; look: Look; outline: boolean }) {
  const ink = outline ? look.accent : look.on;
  return (
    <View style={[s.tag, outline ? [s.tagOutline, { borderColor: look.accent }] : { backgroundColor: look.accent }]}>
      <Icon name={icon} size={15} c={ink} />
      <T v="footMedium" c={ink} style={s.tagText}>
        {label}
      </T>
    </View>
  );
}

/** Short titles biggest (48), long ones 40, very long ones smaller still; a step down on short screens. */
function titleSize(title: string, short: boolean) {
  const n = title.trim().length;
  const step = (n <= 18 ? 0 : n <= 60 ? 1 : 2) + (short ? 1 : 0);
  return [s.titleL, s.titleM, s.titleS, s.titleXS][step];
}

/**
 * The time of the alarm or reminder, small and bold above the title: "7:00 AM"; pre-alarms
 * "7:00 AM, in 15 min"; reminder days "Due Fri 11 Dec, in 3 days" or "Was due Mon 7 Dec".
 */
function TimeLine({
  trigger,
  item,
  now,
  nowMin,
  look,
}: {
  trigger: NativeTrigger | null;
  item?: Item;
  now: number;
  nowMin: number;
  look: Look;
}) {
  const line = (bold: string, rest = '', tint = look.accent) => (
    <T v="headline" c={tint} style={s.timeLine}>
      {bold}
      {rest ? (
        <T v="body" c={look.text}>
          {rest}
        </T>
      ) : null}
    </T>
  );
  if (!trigger || !item) return line(fmtTime(nowMin));
  const time = fmtTime(item.time);
  if (trigger.kind === 'pre') {
    const left = atTime(trigger.occurrence, item.time).getTime() - now;
    if (left < -60_000) return line(time, item.kind === 'alarm' ? ', alarm has rung' : ', was due');
    return line(time, left < 60_000 ? ', now' : `, in ${fmtLeft(left)}`);
  }
  if (trigger.kind === 'window') {
    const today = todayYmd(new Date(now));
    const days = diffDays(today, trigger.occurrence);
    const last = trigger.last ? ', last reminder' : '';
    if (trigger.occurrence < today) return line(`Was due ${fmtDate(trigger.occurrence)}`, last, OVERDUE);
    if (days === 0) return line(time, ', due today');
    return line(`Due ${fmtDate(trigger.occurrence)}`, `, in ${days} ${days === 1 ? 'day' : 'days'}`);
  }
  return line(time);
}

/** A task with a round tick: filled white with a tick once done, and the words struck through. */
function TaskRow({ line, look, onToggle }: { line: Line; look: Look; onToggle: () => void }) {
  return (
    <Pressable
      onPress={onToggle}
      style={[s.task, line.level === 1 && s.subtask]}
      accessibilityRole="checkbox"
      accessibilityState={{ checked: line.done }}>
      <View style={[s.circle, line.done && s.circleDone]}>
        {line.done ? <Icon name="check-bold" size={14} c={look.bg} /> : null}
      </View>
      <T v="body" c={color.white} style={[s.taskText, line.done && s.taskDone]}>
        {line.text}
      </T>
    </Pressable>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: 20 },
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },
  top: { alignItems: 'center', gap: 12 },
  logo: { width: 48, height: 36 },
  tag: {
    height: 28,
    borderRadius: 14,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  tagOutline: { borderWidth: 1.5, paddingHorizontal: 10.5 },
  tagText: { fontFamily: font.semibold },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6 },
  // Left-aligned block in the middle of the screen.
  middle: { flex: 1, justifyContent: 'center', paddingVertical: 16 },
  // Time line and title stay put; what is under them scrolls when it no longer fits.
  group: { flexShrink: 1, alignItems: 'stretch', gap: 6 },
  timeLine: { fontSize: 17, lineHeight: 22 },
  title: { fontFamily: font.semibold, color: color.white },
  titleL: { fontSize: 48, lineHeight: 54, letterSpacing: -1 },
  titleM: { fontSize: 40, lineHeight: 46, letterSpacing: -0.8 },
  titleS: { fontSize: 34, lineHeight: 40, letterSpacing: -0.5 },
  titleXS: { fontSize: 28, lineHeight: 34, letterSpacing: -0.4 },
  scroll: { flexGrow: 0, flexShrink: 1 },
  scrollIn: { paddingTop: 8, paddingBottom: 4, gap: 16 },
  notes: { gap: 6 },
  note: { fontSize: 17, lineHeight: 25 },
  tasksArea: { alignItems: 'flex-start' },
  pill: {
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    paddingLeft: 16,
    paddingRight: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  list: { alignSelf: 'stretch', marginTop: 8 },
  task: { flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 40, paddingVertical: 6 },
  subtask: { paddingLeft: 34 },
  circle: {
    width: 22,
    height: 22,
    borderRadius: 11,
    borderWidth: 1.5,
    borderColor: 'rgba(255,255,255,0.7)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  circleDone: { backgroundColor: color.white, borderColor: color.white },
  taskText: { flexShrink: 1 },
  taskDone: { textDecorationLine: 'line-through', opacity: 0.7 },
  actions: { gap: 12 },
  row: { flexDirection: 'row', gap: 12 },
  capsule: {
    flex: 1,
    height: BUTTON,
    borderRadius: BUTTON / 2,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 2,
    paddingHorizontal: 8,
  },
  capsuleRow: { flexDirection: 'row', gap: 8 },
  missionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 4 },
  snoozedTitle: { textAlign: 'center', marginTop: 8 },
});
