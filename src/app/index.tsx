import { Image } from 'expo-image';
import { router, useFocusEffect } from 'expo-router';
import * as Updates from 'expo-updates';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppState, BackHandler, Pressable, ScrollView, StyleSheet, View, type HostInstance } from 'react-native';
import { ScrollView as GestureScrollView } from 'react-native-gesture-handler';
import Animated, { LinearTransition } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import type { Permissions, RingState } from '../../modules/celestial-alarm';
import { TasksView } from '../home/TasksView';
import { minutesOf, ymd } from '../lib/dates';
import { cancelSnooze, getMissed, getPermissions, getRingState, hasEngine } from '../lib/engine';
import { amPm, fmtClock, fmtDate, fmtDay, fmtLeft, fmtTime, repeatLabel } from '../lib/format';
import { bump, success, tick } from '../lib/haptics';
import {
  currentOccurrence,
  listEntries,
  nextRing,
  preOffsets,
  taskCount,
  titleOf,
  type Group,
  type ListEntry,
} from '../lib/schedule';
import { preWord, ringWord, skipMenu, skippingLabel, skipToast, upcomingSkipsUndone, withSkips } from '../lib/skip';
import { useStore, useUi } from '../lib/store';
import { taskEntries } from '../lib/tasks';
import type { Item, Kind } from '../lib/types';
import { BAR_HEIGHT, BottomBar, type Tab } from '../ui/BottomBar';
import { Button, Chip, Switch } from '../ui/controls';
import { Icon, MISSION_ICONS, PartIcon } from '../ui/Icon';
import { PopupMenu, useAnchor, type MenuOption } from '../ui/popups';
import { SwipeToDelete } from '../ui/SwipeToDelete';
import { T } from '../ui/Text';
import { accentFor, color, SIDE } from '../ui/theme';

const GROUP_TITLES: Record<Group, string> = {
  notdone: 'Not done',
  today: 'Today',
  tomorrow: 'Tomorrow',
  later: 'Later',
  off: 'Off',
};

type Filter = 'all' | 'alarm' | 'reminder' | `tag:${string}`;
type Page = 'alarms' | 'tasks';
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

// More pages (Notes, then Claude's) join once they have something to show.
const PAGES: Tab<Page>[] = [
  { key: 'alarms', label: 'Alarms', icon: 'alarm', iconOn: 'alarm' },
  { key: 'tasks', label: 'Tasks', icon: 'checkbox-marked-circle-outline', iconOn: 'checkbox-marked-circle' },
];

export default function Home() {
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
  const [filter, setFilter] = useState<Filter>('all');
  const [page, setPage] = useState<Page>('alarms');
  const pageRef = useRef(page);
  useEffect(() => {
    pageRef.current = page;
  }, [page]);
  const addMenu = useAnchor<'add'>();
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

  // Back on another page returns to Alarms first; Back on Alarms leaves the app as usual.
  useFocusEffect(
    useCallback(() => {
      const sub = BackHandler.addEventListener('hardwareBackPress', () => {
        if (pageRef.current === 'alarms') return false;
        setPage('alarms');
        return true;
      });
      return () => sub.remove();
    }, []),
  );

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
    const out: { group: Group; list: ListEntry[] }[] = [];
    for (const e of entries) {
      const last = out[out.length - 1];
      if (last && last.group === e.group) last.list.push(e);
      else out.push({ group: e.group, list: [e] });
    }
    return out;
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
      <View style={s.header}>
        <View style={s.brand}>
          <Image source={require('../../assets/images/mark.png')} style={s.mark} contentFit="contain" />
          <T v="title">Celestial</T>
        </View>
        <Pressable
          onPress={() => router.push('/setup')}
          hitSlop={10}
          accessibilityLabel="Settings and test"
          style={s.iconBtn}>
          <Icon name="cog-outline" size={24} c={color.ink2} />
        </Pressable>
      </View>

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
        {tags.map((t) => (
          <Chip
            key={t.id}
            small
            label={t.name}
            dot={t.color}
            selected={filter === `tag:${t.id}`}
            onPress={() => setFilter(filter === `tag:${t.id}` ? 'all' : `tag:${t.id}`)}
          />
        ))}
      </ScrollView>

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

        {(page === 'alarms' ? groups : []).map(({ group, list }) => (
          <View key={group}>
            <T v="footMedium" c={group === 'notdone' ? color.red : color.ink2} style={s.groupTitle}>
              {GROUP_TITLES[group]}
            </T>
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
                tagColor={tags.find((t) => t.id === e.item.tagId)?.color}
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
        ))}
      </GestureScrollView>

      <Pressable
        ref={addMenu.ref('add')}
        onPress={() => {
          bump();
          addMenu.show('add');
        }}
        accessibilityLabel="New alarm or reminder"
        accessibilityRole="button"
        style={({ pressed }) => [s.fab, { bottom: insets.bottom + BAR_HEIGHT + 16 }, pressed && s.fabPressed]}>
        <Icon name="plus" size={30} c={color.ink} />
      </Pressable>
      <BottomBar tabs={PAGES} value={page} onChange={setPage} />
      <PopupMenu
        anchor={addMenu.rectFor('add')}
        plain
        width={210}
        options={[
          { key: 'alarm', label: 'Alarm', icon: 'alarm' },
          { key: 'reminder', label: 'Reminder', icon: 'bell-outline', iconColor: color.blue },
        ]}
        onSelect={(k) => create(k as Kind)}
        onClose={addMenu.close}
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
  tagColor,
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
  tagColor?: string;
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
    <Animated.View layout={move}>
      <SwipeToDelete
        onDelete={onDelete}
        onSwiping={(active) => {
          swiping.current = active;
        }}>
        <Pressable
          onPress={() => {
            if (!swiping.current) router.push({ pathname: '/edit', params: { id: item.id } });
          }}
          style={({ pressed }) => [s.row, reminder && s.rowReminder, pressed && s.rowPressed]}
          accessibilityRole="button"
          accessibilityLabel={`${titleOf(item)}, ${fmtTime(item.time)}`}
          accessibilityActions={[{ name: 'delete', label: 'Delete' }]}
          onAccessibilityAction={(e) => e.nativeEvent.actionName === 'delete' && onDelete()}>
          <View style={[s.tagBar, { backgroundColor: tagColor ?? 'transparent' }]} />
          <View style={s.rowMain}>
            <View style={s.line1}>
              <PartIcon minutes={item.time} size={20} c={off ? color.ink3 : undefined} />
              <T v="big" c={ink} tabular style={s.time}>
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
              {reminder ? <Icon name="bell-outline" size={16} c={off ? sub : color.blue} style={s.titleIcon} /> : null}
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
              {skipping && !off ? (
                <View style={s.metaItem}>
                  <Icon name="skip-next-outline" size={15} c={ink} />
                  <T v="cap" c={ink}>
                    {skipping}
                  </T>
                </View>
              ) : null}
              {pre > 0 ? (
                <View style={s.metaItem}>
                  {Array.from({ length: Math.min(pre, 6) }, (_, i) => (
                    <View key={i} style={[s.preDot, off && s.preDotOff]} />
                  ))}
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
                    {tasks.done}/{tasks.total}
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
              {overdue ? (
                <View style={s.metaItem}>
                  <T v="cap" c={color.red}>
                    Due {fmtDate(overdue)}
                  </T>
                </View>
              ) : null}
            </View>
            {overdue ? (
              <Pressable
                onPress={onDone}
                style={({ pressed }) => [s.donePill, { backgroundColor: accent.main }, pressed && s.pressed]}
                accessibilityRole="button">
                <Icon name="check" size={16} c={accent.on} />
                <T v="footMedium" c={accent.on}>
                  Mark done
                </T>
              </Pressable>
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
  header: {
    height: 60,
    paddingHorizontal: SIDE,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  mark: { width: 34, height: 34 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  fab: {
    position: 'absolute',
    right: SIDE,
    width: 60,
    height: 60,
    borderRadius: 30,
    backgroundColor: color.yellow,
    alignItems: 'center',
    justifyContent: 'center',
    elevation: 6,
    shadowColor: '#1D1B3A',
    shadowOpacity: 0.22,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: 4 },
  },
  fabPressed: { transform: [{ scale: 0.94 }] },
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
  groupTitle: { paddingHorizontal: SIDE, paddingTop: 18, paddingBottom: 6 },
  // Opaque, so the red Delete underneath only shows while swiping.
  row: {
    flexDirection: 'row',
    backgroundColor: color.bg,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: color.line,
  },
  rowReminder: { backgroundColor: color.blueRow },
  rowPressed: { backgroundColor: color.fill },
  tagBar: { width: 4, marginVertical: 10, borderTopRightRadius: 2, borderBottomRightRadius: 2 },
  rowMain: { flex: 1, paddingLeft: SIDE - 4, paddingRight: SIDE, paddingVertical: 12, gap: 2 },
  line1: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  time: { marginLeft: 2 },
  ampm: { marginTop: 8 },
  left: { flexDirection: 'row', alignItems: 'center', gap: 4, marginRight: 10 },
  line2: { flexDirection: 'row', alignItems: 'flex-start', gap: 6 },
  // Centred on the name's first line.
  titleIcon: { marginTop: 2.5 },
  // Same width as the switch above it, so the dots sit right under its middle.
  more: { width: 51, height: 22, alignItems: 'center', justifyContent: 'center', marginLeft: 8 },
  meta: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', columnGap: 12, rowGap: 4, marginTop: 4 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  preDot: { width: 6, height: 6, borderRadius: 3, backgroundColor: color.navy },
  preDotOff: { backgroundColor: color.ink3 },
  donePill: {
    alignSelf: 'flex-start',
    marginTop: 8,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    height: 32,
    borderRadius: 16,
  },
});
