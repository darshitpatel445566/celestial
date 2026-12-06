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
import { Checkbox } from '../ui/controls';
import { Icon, MISSION_ICONS, PartIcon } from '../ui/Icon';
import { SlideToConfirm } from '../ui/SlideToConfirm';
import { T } from '../ui/Text';
import { color, font, SIDE, type Accent } from '../ui/theme';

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

const DIM = 'rgba(255,255,255,0.66)';
const SOFT = 'rgba(255,255,255,0.86)';
/** Quiet while solving a mission; the full ring returns after this long without a touch. */
const MISSION_IDLE_MS = 10_000;
/** Quiet while reading the tasks; the full ring returns after a minute without a touch. */
const TASKS_IDLE_MS = 60_000;
const move = LinearTransition.duration(240);

type Look = { bg: string; accent: Accent };

const ALARM_LOOK: Look = { bg: color.navy, accent: { main: color.yellow, soft: color.yellowSoft, on: color.ink } };
const REMINDER_LOOK: Look = {
  bg: color.blueNight,
  accent: { main: color.white, soft: 'rgba(255,255,255,0.2)', on: color.blueNight },
};

/** Opens over the lock screen while an alarm, reminder or pre-alarm rings. */
export default function RingScreen() {
  const params = useLocalSearchParams<{ demo?: string }>();
  const insets = useSafeAreaInsets();
  const { height: screenH } = useWindowDimensions();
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
  const canMarkDone = !!item && !!occurrence && tracksDone(item);
  // Exactly double the old 64; very short screens get a little less so the words above still fit.
  const big = screenH >= 720 ? 128 : 96;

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

  // Nothing ringing: go home.
  useEffect(() => {
    if (!ringing && stage === 'ring' && !leaving.current) {
      leaving.current = true;
      releaseLockScreen(false);
      router.replace('/');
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

  const label = [
    isPre ? (isReminder ? 'Pre-reminder' : 'Pre-alarm') : isReminder ? 'Reminder' : 'Alarm',
    preSnoozed ? 'snoozed' : !isPre && state && state.snoozeCount > 0 ? `snoozed ${state.snoozeCount}×` : '',
    open && ringing ? (loud ? 'ringing again' : 'quiet while you read') : '',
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
              style={({ pressed }) => [s.big, { height: big }, s.snooze, pressed && s.pressed]}
              accessibilityRole="button"
              accessibilityLabel={`Snooze ${snoozeMin} minutes`}>
              <Icon name="alarm-snooze" size={26} c={color.white} />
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
              style={({ pressed }) => [s.big, { height: big, backgroundColor: look.accent.main }, pressed && s.pressed]}
              accessibilityRole="button">
              <Icon name="check" size={26} c={look.accent.on} />
              <T v="headline" c={look.accent.on}>
                Mark done
              </T>
            </Pressable>
          ) : null}
        </View>
      ) : null}
      <SlideToConfirm
        label={isPre ? 'Slide to dismiss' : 'Slide to stop'}
        onConfirm={onSlide}
        knob={look.accent.main}
        iconColor={look.accent.on}
        height={big}
        knobIcon={hasMission && item ? MISSION_ICONS[item.mission.type as 'maths' | 'tiles' | 'typing'] : 'chevron-double-right'}
      />
    </View>
  );

  return (
    <View
      style={[s.root, { backgroundColor: look.bg, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 16 }]}>
      <StatusBar style="light" />
      {stage === 'ring' ? (
        <View style={s.flex} onTouchStart={open ? interact : undefined}>
          <View style={s.top}>
            <T v="footMedium" c={DIM}>
              {label}
            </T>
          </View>
          <View style={s.middle}>
            <Animated.View layout={move} style={s.group}>
              <PartIcon minutes={nowMin} size={28} c={look.accent.main} />
              <T
                v="title"
                c={color.white}
                style={[s.title, titleSize(title)]}
                numberOfLines={4}
                adjustsFontSizeToFit
                minimumFontScale={0.6}>
                {title}
              </T>
              <ScrollView
                ref={scroll}
                style={s.scroll}
                contentContainerStyle={s.scrollIn}>
                {notes.map((l) => (
                  <T key={l.id} v="body" c={SOFT} style={s.note}>
                    {l.text}
                  </T>
                ))}
                <InfoLine trigger={trigger} item={item} now={now} nowMin={nowMin} accent={look.accent.main} />
                {tasks.length > 0 ? (
                  <View style={s.tasksArea} onLayout={(e) => (tasksY.current = e.nativeEvent.layout.y)}>
                    <Pressable
                      onPress={toggleTasks}
                      style={({ pressed }) => [s.viewTasks, pressed && s.pressed]}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: open }}
                      accessibilityHint={open ? undefined : 'Quiets the alarm while you read'}>
                      <Icon name={open ? 'chevron-up' : 'format-list-checks'} size={18} c={color.white} />
                      <T v="subMedium" c={color.white}>
                        {open ? 'Hide tasks' : `View ${tasks.length} ${tasks.length === 1 ? 'task' : 'tasks'}`}
                      </T>
                    </Pressable>
                    {open ? (
                      <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(140)} style={s.list}>
                        <TaskList tasks={tasks} accent={look.accent} onToggle={onToggleTask} />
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
                <T v="subMedium" c={look.accent.main}>
                  Snooze
                </T>
              </Pressable>
            ) : null}
          </View>
          <MissionRunner
            mission={item.mission}
            accent={look.accent.main}
            onInteract={interact}
            onDone={doneAfterMission ? markDone : finish}
          />
        </View>
      ) : null}

      {stage === 'snoozed' ? (
        <View style={[s.flex, s.center]}>
          <Icon name="sleep" size={40} c={look.accent.main} />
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

/** Short titles very big; long ones smaller so they still fit in a few lines. */
function titleSize(title: string) {
  const n = title.trim().length;
  if (n <= 14) return s.titleL;
  if (n <= 28) return s.titleM;
  return s.titleS;
}

/** The one small time line: now (alarm), time to the alarm (pre-alarm), or the due date (reminder). */
function InfoLine({
  trigger,
  item,
  now,
  nowMin,
  accent,
}: {
  trigger: NativeTrigger | null;
  item?: Item;
  now: number;
  nowMin: number;
  accent: string;
}) {
  if (!trigger || !item) {
    return (
      <T v="callout" c={DIM} style={s.info}>
        {fmtTime(nowMin)}
      </T>
    );
  }
  const what = item.kind === 'alarm' ? 'Alarm' : 'Due';
  if (trigger.kind === 'pre') {
    const left = atTime(trigger.occurrence, item.time).getTime() - now;
    return (
      <T v="callout" c={DIM} style={s.info}>
        {left < -60_000
          ? `${item.kind === 'alarm' ? 'Alarm was' : 'Was due'} at ${fmtTime(item.time)}`
          : left < 60_000
            ? `${what} at ${fmtTime(item.time)} · now`
            : `${what} at ${fmtTime(item.time)} · in ${fmtLeft(left)}`}
      </T>
    );
  }
  if (trigger.kind === 'window') {
    const today = todayYmd(new Date(now));
    const past = trigger.occurrence < today;
    const days = diffDays(today, trigger.occurrence);
    return (
      <View style={s.infoCol}>
        <T v="callout" c={past ? '#FF9EA1' : DIM} style={s.info}>
          {past
            ? `Was due ${fmtDate(trigger.occurrence)}`
            : days === 0
              ? `Due today · ${fmtTime(item.time)}`
              : `Due ${fmtDate(trigger.occurrence)} · in ${days} ${days === 1 ? 'day' : 'days'}`}
        </T>
        {trigger.last ? (
          <T v="footMedium" c={accent}>
            Last reminder
          </T>
        ) : null}
      </View>
    );
  }
  return (
    <T v="callout" c={DIM} style={s.info}>
      {fmtTime(nowMin)}
    </T>
  );
}

function TaskList({ tasks, accent, onToggle }: { tasks: Line[]; accent: Accent; onToggle: (id: string) => void }) {
  return (
    <>
      {tasks.map((l) => (
        <Pressable
          key={l.id}
          onPress={() => onToggle(l.id)}
          style={[s.task, l.level === 1 && s.subtask]}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: l.done }}>
          <Checkbox checked={l.done} onPress={() => onToggle(l.id)} round accent={accent} />
          <T v="body" c={l.done ? DIM : color.white} style={[s.taskText, l.done && s.strike]}>
            {l.text}
          </T>
        </Pressable>
      ))}
    </>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, paddingHorizontal: SIDE },
  flex: { flex: 1 },
  pressed: { opacity: 0.7 },
  top: { alignItems: 'center', minHeight: 24 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 6 },
  middle: { flex: 1, justifyContent: 'center', paddingVertical: 12 },
  // Title stays put; what is under it scrolls when it no longer fits.
  group: { flexShrink: 1, alignItems: 'center', gap: 10 },
  title: { textAlign: 'center', fontFamily: font.semibold },
  titleL: { fontSize: 52, lineHeight: 58, letterSpacing: -1 },
  titleM: { fontSize: 42, lineHeight: 48, letterSpacing: -0.8 },
  titleS: { fontSize: 34, lineHeight: 40, letterSpacing: -0.5 },
  scroll: { flexGrow: 0, flexShrink: 1, alignSelf: 'stretch' },
  scrollIn: { alignItems: 'center', gap: 8, paddingBottom: 4 },
  note: { textAlign: 'center' },
  info: { textAlign: 'center' },
  infoCol: { alignItems: 'center', gap: 4 },
  tasksArea: { alignItems: 'center', alignSelf: 'stretch', marginTop: 10 },
  viewTasks: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: 16,
    height: 40,
    borderRadius: 20,
    backgroundColor: 'rgba(255,255,255,0.14)',
  },
  // A centred block; the rows inside line up on the left so the boxes form a neat column.
  list: { alignSelf: 'center', maxWidth: '100%', marginTop: 10 },
  actions: { gap: 12 },
  row: { flexDirection: 'row', gap: 12 },
  big: { flex: 1, borderRadius: 32, alignItems: 'center', justifyContent: 'center', gap: 6, paddingHorizontal: 8 },
  snooze: { backgroundColor: 'rgba(255,255,255,0.14)' },
  missionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingBottom: 4 },
  snoozedTitle: { textAlign: 'center', marginTop: 8 },
  task: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 8 },
  subtask: { paddingLeft: 30 },
  taskText: { flexShrink: 1 },
  strike: { textDecorationLine: 'line-through' },
});
