import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import * as Updates from 'expo-updates';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, Pressable, ScrollView, StyleSheet, View, type HostInstance } from 'react-native';
import { ScrollView as GestureScrollView } from 'react-native-gesture-handler';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Permissions, RingState } from '../../modules/celestial-alarm';
import { minutesOf, ymd } from '../lib/dates';
import { cancelSnooze, getMissed, getPermissions, getRingState, hasEngine } from '../lib/engine';
import { amPm, fmtClock, fmtDate, fmtDay, fmtLeft, fmtTime, repeatLabel } from '../lib/format';
import { success, tick } from '../lib/haptics';
import {
  currentOccurrence,
  listEntries,
  nextRing,
  preOffsets,
  taskCount,
  titleOf,
  type ListEntry,
} from '../lib/schedule';
import { preWord, ringWord, skipMenu, skippingLabel, skipToast, upcomingSkipsUndone, withSkips } from '../lib/skip';
import { useStore, useUi } from '../lib/store';
import { taskEntries } from '../lib/tasks';
import type { Item, Kind } from '../lib/types';
import { AddButton, newNoteParams } from '../ui/AddMenu';
import { BAR_HEIGHT } from '../ui/BottomBar';
import { Button, Chip, Sheet, Switch } from '../ui/controls';
import { Icon, MISSION_ICONS, PartIcon } from '../ui/Icon';
import { PopupMenu, useAnchor, type MenuOption } from '../ui/popups';
import { SwipeToDelete } from '../ui/SwipeToDelete';
import { TabHeader } from '../ui/TabHeader';
import { T } from '../ui/Text';
import { accentFor, color, SIDE } from '../ui/theme';
import { TasksView } from './TasksView';

/** The Alarms page by day (Not done, Today, Tomorrow, Later, Off), each day's alarms and reminders apart, soonest first. */
type Day = 'notdone' | 'today' | 'tomorrow' | 'later' | 'off';
const DAYS: Day[] = ['notdone', 'today', 'tomorrow', 'later', 'off'];
const DAY_TITLES: Record<Day, string> = { notdone: 'Not done', today: 'Today', tomorrow: 'Tomorrow', later: 'Later', off: 'Off' };

const PAGE_NAMES = { alarms: 'Alarms', tasks: 'Tasks' } as const;
type RowAction = 'next' | 'nextPre' | 'allPre' | 'undoSkip' | 'duplicate' | 'delete';

/** Rows slide into place when one is deleted or the order changes. */
const move = LinearTransition.duration(220);

/** The ⋯ menu of a row. With a skip coming up it offers to undo that, rather than a second skip. */
function rowMenuOptions(item: Item, now: Date): MenuOption<RowAction>[] {
  const m = skipMenu(item, now);
  const out: MenuOption<RowAction>[] = [];
  if (m.skipped.length) {
    out.push({ key: 'undoSkip', label: 'Undo skip', icon: 'undo-variant' });
  } else {
    if (m.next) {
      out.push({
        key: 'next',
        label: `Skip next ${ringWord(item)}`,
        icon: item.kind === 'alarm' ? 'alarm-off' : 'bell-off-outline',
      });
    }
    if (m.nextPre) out.push({ key: 'nextPre', label: `Skip next ${preWord(item)}`, icon: 'skip-next-outline' });
    if (m.allPre) out.push({ key: 'allPre', label: `Skip all ${preWord(item)}s`, icon: 'skip-forward-outline' });
  }
  out.push({ key: 'duplicate', label: 'Duplicate', icon: 'content-copy', dividerBefore: out.length > 0 });
  out.push({ key: 'delete', label: 'Delete', icon: 'delete-outline', danger: true });
  return out;
}

/** The Alarms tab and the Tasks tab: one list of alarms and reminders, or every task in them. */
export function HomePage({ page }: { page: 'alarms' | 'tasks' }) {
  const insets = useSafeAreaInsets();
  const items = useStore((s) => s.items);
  const tags = useStore((s) => s.tags);
  const setEnabled = useStore((s) => s.setEnabled);
  const setDone = useStore((s) => s.setDone);
  const setSkip = useStore((s) => s.setSkip);
  const upsert = useStore((s) => s.upsert);
  const remove = useStore((s) => s.remove);
  const showToast = useUi((s) => s.showToast);
  const updateReady = useUi((s) => s.updateReady);
  const alarmError = useUi((s) => s.alarmError);
  // Shared by both tabs, so a tag picked on Alarms also filters Tasks.
  const filter = useUi((s) => s.homeFilter);
  const setFilter = useUi((s) => s.setHomeFilter);
  const tagOn = filter.startsWith('tag:') ? tags.find((t) => filter === `tag:${t.id}`) : undefined;
  const [tagSheet, setTagSheet] = useState(false);
  const [showOff, setShowOff] = useState(false);
  const rowMenu = useAnchor<string>();
  const menuItem = rowMenu.openKey ? items.find((i) => i.id === rowMenu.openKey) : undefined;
  const [now, setNow] = useState(() => Date.now());
  const [ring, setRing] = useState<RingState | null>(null);
  const [perms, setPerms] = useState<Permissions | null>(null);
  const [missed, setMissed] = useState<Record<string, number>>({});

  const refresh = useCallback(() => {
    setNow(Date.now());
    setRing(getRingState());
    setPerms(getPermissions());
    const m: Record<string, number> = {};
    for (const x of getMissed()) {
      if (Date.now() - x.at < 24 * 3600e3) m[x.alarmId] = Math.max(m[x.alarmId] ?? 0, x.at);
    }
    setMissed(m);
  }, []);

  useFocusEffect(
    useCallback(() => {
      refresh();
      const id = setInterval(refresh, 30000);
      return () => clearInterval(id);
    }, [refresh]),
  );
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => st === 'active' && refresh());
    return () => sub.remove();
  }, [refresh]);

  const filtered = useMemo(
    () =>
      items.filter((i) => {
        if (filter === 'all') return true;
        if (filter === 'alarm' || filter === 'reminder') return i.kind === filter;
        return i.tagId === filter.slice(4);
      }),
    [items, filter],
  );
  const entries = useMemo(() => listEntries(filtered, new Date(now)), [filtered, now]);
  const tasks = useMemo(() => (page === 'tasks' ? taskEntries(filtered, new Date(now)) : []), [filtered, now, page]);
  const groups = useMemo(() => {
    const at = (e: ListEntry) => e.next?.at.getTime() ?? Number.MAX_SAFE_INTEGER;
    const of = (day: Day, kind: Kind) => entries.filter((e) => e.group === day && e.item.kind === kind).sort((a, b) => at(a) - at(b));
    return DAYS.map((day) => ({ day, alarms: of(day, 'alarm'), reminders: of(day, 'reminder') })).filter(
      (g) => g.alarms.length + g.reminders.length > 0
    );
  }, [entries]);

  const missing = perms ? [!perms.notifications, !perms.fullScreen, !perms.exactAlarms].filter(Boolean).length : 0;

  const markDone = (e: ListEntry) => {
    if (!e.overdue) return;
    const occ = e.overdue;
    setDone(e.item.id, occ, true);
    success();
    showToast(`Marked done · ${titleOf(e.item)}`, () => setDone(e.item.id, occ, false));
  };

  /** Switching on shows when it will ring, so a one-time alarm moving to tomorrow is never a surprise. */
  const toggle = (id: string, on: boolean) => {
    setEnabled(id, on);
    if (!on) {
      cancelSnooze(id);
      return;
    }
    const item = useStore.getState().items.find((i) => i.id === id);
    if (!item) return;
    const word = item.kind === 'alarm' ? 'Alarm' : 'Reminder';
    const next = nextRing(item);
    showToast(next ? `${word} on · ${fmtDay(ymd(next.at))} · ${fmtTime(minutesOf(next.at))}` : `${word} on`);
  };

  const create = (kind: Kind) => router.push({ pathname: '/edit', params: { kind } });

  /** Deleted at once; the bar below offers Undo for a few seconds. */
  const deleteItem = (item: Item) => {
    cancelSnooze(item.id);
    remove(item.id);
    showToast(`Deleted · ${titleOf(item)}`, () => upsert(item), 'delete-outline');
  };

  const onRowAction = (item: Item, action: RowAction) => {
    if (action === 'delete') return deleteItem(item);
    if (action === 'duplicate') return router.push({ pathname: '/edit', params: { copy: item.id } });
    const before = item.skip ?? [];
    const undo = () => setSkip(item.id, before);
    if (action === 'undoSkip') {
      setSkip(item.id, upcomingSkipsUndone(item));
      showToast(`Skip undone · ${titleOf(item)}`, undo, 'undo-variant');
      return;
    }
    const choice = skipMenu(item)[action];
    if (!choice) return;
    setSkip(item.id, withSkips(item, choice.keys).skip ?? []);
    // Its pre-alarms had started (one may be snoozed): no more ringing for this one.
    if (choice.started) cancelSnooze(item.id);
    showToast(skipToast(item, action, choice), undo, 'skip-next-outline');
  };

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <TabHeader title={PAGE_NAMES[page]} />

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={s.filtersScroll}
        contentContainerStyle={s.filters}>
        <Chip small label="All" selected={filter === 'all'} onPress={() => setFilter('all')} />
        <Chip small label="Alarms" icon="alarm" selected={filter === 'alarm'} onPress={() => setFilter('alarm')} />
        <Chip
          small
          label="Reminders"
          icon="bell-outline"
          selected={filter === 'reminder'}
          onPress={() => setFilter('reminder')}
        />
        {tags.length ? (
          <Chip
            small
            label={tagOn ? tagOn.name : 'Tag'}
            icon={tagOn ? undefined : 'tag-outline'}
            dot={tagOn?.color}
            selected={!!tagOn}
            onPress={() => setTagSheet(true)}
          />
        ) : null}
      </ScrollView>
      <Sheet visible={tagSheet} onClose={() => setTagSheet(false)} title="Show one tag">
        {[{ id: '', name: 'All tags', color: '' }, ...tags].map((t) => {
          const on = t.id ? filter === `tag:${t.id}` : !tagOn;
          return (
            <Pressable
              key={t.id || 'all'}
              onPress={() => {
                setFilter(t.id ? `tag:${t.id}` : 'all');
                setTagSheet(false);
              }}
              style={({ pressed }) => [s.sheetRow, pressed && s.rowPressed]}
              accessibilityRole="button"
              accessibilityState={{ selected: on }}>
              {t.color ? (
                <View style={[s.tagDot, s.tagDotBig, { backgroundColor: t.color }]} />
              ) : (
                <Icon name="tag-multiple-outline" size={20} c={color.ink} />
              )}
              <T v="body" style={s.flex}>
                {t.name}
              </T>
              {on ? <Icon name="check" size={22} c={color.ink} /> : null}
            </Pressable>
          );
        })}
      </Sheet>

      <GestureScrollView contentContainerStyle={{ paddingBottom: insets.bottom + BAR_HEIGHT + 96 }}>
        {alarmError ? (
          <Pressable style={[s.notice, s.noticeBad]} onPress={() => router.push('/setup')} accessibilityRole="button">
            <Icon name="alert-circle-outline" size={22} c={color.red} />
            <View style={s.noticeText}>
              <T v="subMedium">Alarms could not be set on this phone</T>
              <T v="foot" c={color.ink2}>
                Tap to see what went wrong
              </T>
            </View>
            <Icon name="chevron-right" size={22} c={color.ink2} />
          </Pressable>
        ) : null}

        {hasEngine && missing > 0 ? (
          <Pressable style={s.notice} onPress={() => router.push('/setup')} accessibilityRole="button">
            <Icon name="alarm-check" size={22} c={color.ink} />
            <View style={s.noticeText}>
              <T v="subMedium">
                {missing === 1 ? '1 setting is' : `${missing} settings are`} needed so alarms can ring
              </T>
              <T v="foot" c={color.ink2}>
                Tap to fix it in a few seconds
              </T>
            </View>
            <Icon name="chevron-right" size={22} c={color.ink2} />
          </Pressable>
        ) : null}

        {updateReady ? (
          <View style={s.notice}>
            <Icon name="star-four-points-outline" size={22} c={color.ink} />
            <View style={s.noticeText}>
              <T v="subMedium">A new version is ready</T>
              <T v="foot" c={color.ink2}>
                Restart to use it
              </T>
            </View>
            <Button
              label="Restart"
              kind="secondary"
              style={s.restart}
              onPress={() => Updates.reloadAsync().catch(() => {})}
            />
          </View>
        ) : null}

        {page === 'tasks' ? <TasksView entries={tasks} /> : null}

        {page === 'alarms' && items.length === 0 ? (
          <View style={s.empty}>
            <Image source={require('../../assets/images/mark.png')} style={s.emptyMark} contentFit="contain" />
            <T v="headline">No alarms yet</T>
            <T v="sub" c={color.ink2} style={s.emptyText}>
              Set one with pre-alarms, or a reminder with daily nudges before it’s due.
            </T>
            <Button label="New alarm" icon="plus" onPress={() => create('alarm')} style={s.emptyBtn} />
          </View>
        ) : null}

        {(page === 'alarms' ? groups : []).map(({ day, alarms, reminders }) => (
          <View key={day}>
            <Pressable
              disabled={day !== 'off'}
              onPress={() => setShowOff((v) => !v)}
              style={s.dayHead}
              accessibilityRole={day === 'off' ? 'button' : 'header'}>
              <T v="headline" c={day === 'notdone' ? color.red : day === 'off' ? color.ink2 : color.ink} style={s.dayTitle}>
                {DAY_TITLES[day]}
              </T>
              <T v="foot" c={day === 'notdone' ? color.red : color.ink2} style={s.flex}>
                {day === 'today' || day === 'tomorrow'
                  ? fmtDate(ymd(new Date(now + (day === 'tomorrow' ? 864e5 : 0))))
                  : String(alarms.length + reminders.length)}
              </T>
              {day === 'off' ? <Icon name={showOff ? 'chevron-up' : 'chevron-down'} size={22} c={color.ink2} /> : null}
            </Pressable>
            {day === 'off' && !showOff
              ? null
              : ([['Alarms', alarms], ['Reminders', reminders]] as const).map(([name, list]) =>
                  list.length ? (
                    <View key={name}>
                      <View style={s.groupHead}>
                        <T v="footMedium" c={color.ink2}>
                          {name}
                        </T>
                        <View style={s.count}>
                          <T v="cap" c={color.ink2} tabular>
                            {list.length}
                          </T>
                        </View>
                      </View>
                      {list.map((e) => (
                      <AlarmRow
                        key={e.item.id}
                        entry={e}
                        now={now}
                        skipping={skippingLabel(e.item, new Date(now))}
                        menuRef={rowMenu.ref(e.item.id)}
                        onMenu={() => {
                          tick();
                          rowMenu.show(e.item.id);
                        }}
                        onDelete={() => deleteItem(e.item)}
                        tag={tags.find((t) => t.id === e.item.tagId)}
                        snoozedUntil={
                          ring?.snoozed && ring.trigger?.alarmId === e.item.id
                            ? ring.snoozedUntil
                            : ring?.ringing && ring.trigger?.alarmId === e.item.id
                              ? -1
                              : 0
                        }
                        missedAt={missed[e.item.id]}
                        onToggle={(on) => toggle(e.item.id, on)}
                        onDone={() => markDone(e)}
                      />
                      ))}
                    </View>
                  ) : null
                )}
          </View>
        ))}
      </GestureScrollView>

      <AddButton
        bottom={insets.bottom + BAR_HEIGHT + 16}
        onPick={(choice) => {
          if (choice === 'reminder' || choice === 'alarm') create(choice);
          else router.push({ pathname: '/note', params: { from: PAGE_NAMES[page], ...newNoteParams(choice) } });
        }}
      />
      <PopupMenu
        anchor={menuItem ? rowMenu.rectFor(menuItem.id) : null}
        plain
        width={270}
        options={menuItem ? rowMenuOptions(menuItem, new Date()) : []}
        onSelect={(k) => menuItem && onRowAction(menuItem, k)}
        onClose={rowMenu.close}
      />
    </View>
  );
}

function AlarmRow({
  entry,
  now,
  skipping,
  menuRef,
  onMenu,
  onDelete,
  tag,
  snoozedUntil,
  missedAt,
  onToggle,
  onDone,
}: {
  entry: ListEntry;
  now: number;
  /** "Skipping Tue 7:00 AM" */
  skipping: string | null;
  menuRef: (node: HostInstance | null) => void;
  onMenu: () => void;
  onDelete: () => void;
  tag?: { name: string; color: string };
  /** >0 snoozed until; -1 ringing now; 0 neither */
  snoozedUntil: number;
  missedAt?: number;
  onToggle: (on: boolean) => void;
  onDone: () => void;
}) {
  const { item, group, next, overdue } = entry;
  const off = group === 'off';
  const reminder = item.kind === 'reminder';
  const accent = accentFor(item.kind);
  const pre = preOffsets(item).length;
  const tasks = taskCount(item, currentOccurrence(item));
  const ink = off ? color.ink3 : color.ink;
  const sub = off ? color.ink3 : color.ink2;
  const nextDay = next ? ymd(next.at) : null;
  // A swipe that ends on the row is not a tap.
  const swiping = useRef(false);
  return (
    <Animated.View layout={move} style={s.alarmCard}>
      <SwipeToDelete
        onDelete={onDelete}
        onSwiping={(active) => {
          swiping.current = active;
        }}>
        <Pressable
          onPress={() => {
            if (!swiping.current) router.push({ pathname: '/edit', params: { id: item.id } });
          }}
          style={({ pressed }) => [s.row, pressed && s.rowPressed]}
          accessibilityRole="button"
          accessibilityLabel={`${titleOf(item)}, ${fmtTime(item.time)}`}
          accessibilityActions={[{ name: 'delete', label: 'Delete' }]}
          onAccessibilityAction={(e) => e.nativeEvent.actionName === 'delete' && onDelete()}>
          <View style={[s.typeBar, { backgroundColor: off ? color.line : reminder ? color.blue : color.yellow }]} />
          <View style={s.rowMain}>
            <View style={s.line1}>
              <PartIcon minutes={item.time} size={18} c={off ? color.ink3 : undefined} />
              <T v="title" c={ink} tabular style={s.time}>
                {fmtClock(item.time)}
              </T>
              <T v="subMedium" c={ink} style={s.ampm}>
                {amPm(item.time)}
              </T>
              <View style={s.flex} />
              {snoozedUntil === -1 ? (
                <View style={s.left}>
                  <Icon name="bell-ring-outline" size={16} c={color.red} />
                  <T v="foot" c={color.red}>
                    Ringing
                  </T>
                </View>
              ) : snoozedUntil > 0 ? (
                <View style={s.left}>
                  <Icon name="sleep" size={16} c={color.ink2} />
                  <T v="foot" c={color.ink2}>
                    {fmtTime(new Date(snoozedUntil).getHours() * 60 + new Date(snoozedUntil).getMinutes())}
                  </T>
                </View>
              ) : next && !off ? (
                <View style={s.left}>
                  <Icon name="timer-sand" size={15} c={color.ink2} />
                  <T v="foot" c={color.ink2} tabular>
                    {fmtLeft(next.at.getTime() - now)}
                  </T>
                </View>
              ) : null}
              <Switch
                value={item.enabled && !off}
                onChange={onToggle}
                label={`${titleOf(item)} on`}
                accent={accent.main}
              />
            </View>
            <View style={s.line2}>
              {/* A long name shows on two lines. */}
              <T v="callout" c={ink} numberOfLines={2} style={s.flexShrink}>
                {titleOf(item)}
              </T>
              <View style={s.flex} />
              <Pressable
                ref={menuRef}
                onPress={onMenu}
                hitSlop={{ top: 10, bottom: 12, left: 4, right: 4 }}
                style={({ pressed }) => [s.more, pressed && s.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`Options for ${titleOf(item)}`}>
                <Icon name="dots-horizontal" size={22} c={sub} />
              </Pressable>
            </View>
            <View style={s.meta}>
              {tag ? (
                <View style={s.metaItem}>
                  <View style={[s.tagDot, { backgroundColor: tag.color }]} />
                  <T v="cap" c={sub} numberOfLines={1}>
                    {tag.name}
                  </T>
                </View>
              ) : null}
              {skipping && !off ? (
                <View style={s.metaItem}>
                  <Icon name="skip-next-outline" size={15} c={ink} />
                  <T v="cap" c={ink}>
                    {skipping}
                  </T>
                </View>
              ) : null}
              {pre > 0 ? (
                <View style={s.metaItem} accessible accessibilityLabel={reminder ? 'Pre-reminders set' : 'Pre-alarms set'}>
                  <Icon name="bell-plus-outline" size={15} c={sub} />
                </View>
              ) : null}
              {item.taskId ? (
                <View style={s.metaItem}>
                  <Icon name="checkbox-marked-outline" size={14} c={sub} />
                  <T v="cap" c={sub}>
                    Task
                  </T>
                </View>
              ) : null}
              {item.repeat !== 'once' ? (
                <View style={s.metaItem}>
                  <Icon name="repeat" size={14} c={sub} />
                  <T v="cap" c={sub} numberOfLines={1}>
                    {repeatLabel(item)}
                  </T>
                </View>
              ) : null}
              {group === 'later' && nextDay ? (
                <View style={s.metaItem}>
                  <Icon name="calendar-blank-outline" size={14} c={sub} />
                  <T v="cap" c={sub}>
                    {fmtDate(nextDay)}
                  </T>
                </View>
              ) : null}
              {item.mission.type !== 'none' && (item.kind === 'alarm' || item.ringLikeAlarm) ? (
                <View style={s.metaItem}>
                  <Icon name={MISSION_ICONS[item.mission.type]} size={14} c={sub} />
                  <T v="cap" c={sub}>
                    ×{item.mission.rounds}
                  </T>
                </View>
              ) : null}
              {tasks.total > 0 ? (
                <View style={s.metaItem}>
                  <Icon name="checkbox-marked-outline" size={14} c={sub} />
                  <T v="cap" c={sub} tabular>
                    {tasks.done} of {tasks.total} {tasks.total === 1 ? 'task' : 'tasks'}
                  </T>
                </View>
              ) : null}
              {missedAt ? (
                <View style={s.metaItem}>
                  <Icon name="alert-circle-outline" size={14} c={color.red} />
                  <T v="cap" c={color.red}>
                    Missed {fmtTime(new Date(missedAt).getHours() * 60 + new Date(missedAt).getMinutes())}
                  </T>
                </View>
              ) : null}
            </View>
            {overdue ? (
              <View style={s.doneRow}>
                <Pressable
                  onPress={onDone}
                  style={({ pressed }) => [s.donePill, { backgroundColor: accent.main }, pressed && s.pressed]}
                  accessibilityRole="button">
                  <Icon name="check" size={16} c={accent.on} />
                  <T v="footMedium" c={accent.on}>
                    Mark done
                  </T>
                </Pressable>
                <T v="cap" c={color.red}>
                  Due {fmtDate(overdue)}
                </T>
              </View>
            ) : null}
          </View>
        </Pressable>
      </SwipeToDelete>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  flexShrink: { flexShrink: 1 },
  pressed: { opacity: 0.6 },
  filtersScroll: { flexGrow: 0 },
  filters: { paddingHorizontal: SIDE, gap: 8, paddingBottom: 10 },
  notice: {
    marginHorizontal: SIDE,
    marginTop: 6,
    marginBottom: 4,
    padding: 14,
    borderRadius: 16,
    backgroundColor: color.yellowSoft,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  noticeBad: { backgroundColor: color.redSoft },
  noticeText: { flex: 1, gap: 2 },
  restart: { height: 38, paddingHorizontal: 14 },
  empty: { alignItems: 'center', paddingHorizontal: 40, paddingTop: 72, gap: 8 },
  emptyMark: { width: 72, height: 72, opacity: 0.9, marginBottom: 8 },
  emptyText: { textAlign: 'center' },
  emptyBtn: { marginTop: 16, alignSelf: 'stretch' },
  // A day's title, then its small Alarms and Reminders headings.
  dayHead: { flexDirection: 'row', alignItems: 'baseline', gap: 10, paddingHorizontal: SIDE, paddingTop: 22, paddingBottom: 2 },
  dayTitle: { fontSize: 20, lineHeight: 26 },
  groupHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingHorizontal: SIDE,
    paddingTop: 8,
    paddingBottom: 6,
  },
  count: {
    minWidth: 22,
    height: 20,
    paddingHorizontal: 6,
    borderRadius: 10,
    backgroundColor: color.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBad: { backgroundColor: color.redSoft },
  // Each alarm or reminder its own card, a little apart from the next.
  alarmCard: {
    marginHorizontal: 12,
    marginBottom: 4,
    borderRadius: 14,
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderColor: color.line,
    backgroundColor: color.bg,
  },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: SIDE, minHeight: 52 },
  tagDot: { width: 8, height: 8, borderRadius: 4 },
  tagDotBig: { width: 14, height: 14, borderRadius: 7, marginHorizontal: 3 },
  kind: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    paddingHorizontal: 7,
    height: 22,
    borderRadius: 6,
    marginTop: 1,
  },
  // Opaque, so the red Delete underneath only shows while swiping.
  row: {
    flexDirection: 'row',
    backgroundColor: color.bg,
  },
  rowPressed: { backgroundColor: color.fill },
  // Yellow: an alarm; blue: a reminder.
  typeBar: { width: 5 },
  rowMain: { flex: 1, paddingLeft: 12, paddingRight: 14, paddingVertical: 9, gap: 2 },
  line1: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  // Smaller and bolder than before, so about six fit on a screen.
  time: { marginLeft: 2, fontSize: 25, lineHeight: 30 },
  ampm: { marginTop: 5 },
  left: { flexDirection: 'row', alignItems: 'center', gap: 4, marginRight: 10 },
  line2: { flexDirection: 'row', alignItems: 'flex-start', gap: 8 },
  // Same width as the switch above it, so the dots sit right under its middle.
  more: { width: 51, height: 22, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 4, marginTop: 4 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  preDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: color.navy },
  preDotOff: { backgroundColor: color.ink3 },
  doneRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginTop: 8 },
  donePill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 16,
  },
});
