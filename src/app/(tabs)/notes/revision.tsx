import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { addDays, diffDays, parseYmd, today } from '../../../lib/dates';
import { fmtDate, WEEKDAYS_SHORT } from '../../../lib/format';
import { tick } from '../../../lib/haptics';
import { logProblem } from '../../../lib/problems';
import { useUi } from '../../../lib/store';
import { dayStrip, gapsParts, revisionDates, rowDates, standingOf, stepLabel } from '../../../notes/revision';
import { DateRow, LATE_INK } from '../../../notes/RevisionDates';
import { getRevise, listPlans, listRevising, markRevision, setRevise, type RevisingNote } from '../../../notes/revisionDb';
import { clearShownRevision } from '../../../notes/revisionReminders';
import { PlansSheet, ReviseSheet, TimesSheet } from '../../../notes/RevisionSheets';
import { SidePanelButton } from '../../../notes/SidePanel';
import { changeNotes, useNotesQuery, useRefreshOnFocus } from '../../../notes/store';
import { BAR_HEIGHT } from '../../../ui/BottomBar';
import { Chip } from '../../../ui/controls';
import { Icon } from '../../../ui/Icon';
import { PopupMenu, useAnchor } from '../../../ui/popups';
import { T } from '../../../ui/Text';
import { color, SIDE } from '../../../ui/theme';

type RowAction = 'done' | 'skip' | 'dates' | 'stop';
type Group = { key: string; title: string; sub: string; ink: string; notes: RevisingNote[] };

/**
 * Revision, by date: the next two weeks across the top (tap a day for only that day), then the
 * notes under the day they are due: late, today, each coming day, finished. Each note shows its own
 * revision days and its gaps in numbers; its name opens the note, its days open all of them.
 */
export default function RevisionScreen() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  const insets = useSafeAreaInsets();
  useRefreshOnFocus();
  const { data } = useNotesQuery('revision', async (db) => ({ notes: await listRevising(db), plans: (await listPlans(db)).length }));
  const [sheet, setSheet] = useState<'plans' | 'times' | null>(null);
  const [dates, setDates] = useState<string | null>(null);
  const [picked, setPicked] = useState<string | null>(null);
  const hold = useAnchor<string>();
  const held = data?.notes.find((n) => n.id === hold.openKey) ?? null;

  const now = new Date();
  const day = today(now);
  const notes = data?.notes ?? [];
  const strip = dayStrip(
    notes.map((n) => n.due),
    now,
    14
  );
  const inPick = (n: RevisingNote) => !picked || (picked === day ? n.due !== null && n.due <= day : n.due === picked);
  const shown = notes.filter(inPick);
  const lateCount = notes.filter((n) => standingOf(n.due, day) === 'late').length;
  const todayCount = notes.filter((n) => n.due === day).length;

  const groups: Group[] = [];
  const late = shown.filter((n) => standingOf(n.due, day) === 'late');
  if (late.length) groups.push({ key: 'late', title: 'Late', sub: '', ink: LATE_INK, notes: late });
  const todays = shown.filter((n) => n.due === day);
  if (todays.length) groups.push({ key: 'today', title: 'Today', sub: ` · ${fmtDate(day, now)}`, ink: color.ink, notes: todays });
  for (const d of [...new Set(shown.filter((n) => n.due !== null && n.due > day).map((n) => n.due as string))].sort()) {
    const wait = diffDays(day, d);
    groups.push({
      key: d,
      title: fmtDate(d, now),
      sub: ` · ${wait === 1 ? 'tomorrow' : `in ${wait} days`}`,
      ink: color.ink,
      notes: shown.filter((n) => n.due === d),
    });
  }
  const ended = picked ? [] : shown.filter((n) => n.due === null);
  if (ended.length) groups.push({ key: 'ended', title: 'Finished', sub: '', ink: color.ink2, notes: ended });

  const mark = (n: RevisingNote, how: 'done' | 'skip') => {
    tick();
    changeNotes(async (db) => {
      const before = await getRevise(db, n.id);
      await markRevision(db, n.id, how);
      return before;
    })
      .then((before) => {
        clearShownRevision();
        useUi.getState().showToast(`${how === 'done' ? 'Done' : 'Skipped'}: ${n.title}`, () => {
          void changeNotes((db) => setRevise(db, n.id, before));
        });
      })
      .catch((e) => logProblem('Marking a revision', e));
  };
  const run = (n: RevisingNote, k: RowAction) => {
    if (k === 'done' || k === 'skip') mark(n, k);
    else if (k === 'dates') setDates(n.id);
    else
      changeNotes((db) => setRevise(db, n.id, null))
        .then(() => {
          clearShownRevision();
          useUi.getState().showToast(`Not revising ${n.title} now`, () => {
            void changeNotes((db) => setRevise(db, n.id, n.revise));
          });
        })
        .catch((e) => logProblem('Stopping a revision', e));
  };
  const openNote = (n: RevisingNote) => {
    tick();
    router.push({ pathname: '/note', params: { id: n.id, from: 'Revision' } });
  };

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.back} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Back to ${from || 'Notes'}`}>
          <Icon name="chevron-left" size={30} c={color.ink} />
          <T v="body" numberOfLines={1}>
            {from || 'Notes'}
          </T>
        </Pressable>
        <View style={s.headerRight}>
          <Pressable onPress={() => setSheet('plans')} style={s.textButton} accessibilityRole="button">
            <T v="body" c="#8A6400" style={s.medium}>
              Plans
            </T>
          </Pressable>
          <Pressable onPress={() => setSheet('times')} style={s.iconButton} accessibilityRole="button" accessibilityLabel="Reminder times">
            <Icon name="clock-outline" size={23} c={color.ink2} />
          </Pressable>
          <SidePanelButton />
        </View>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + BAR_HEIGHT + 40 }}>
        <View style={s.titleBox}>
          <T v="title">Revision</T>
          <T v="sub" c={color.ink2}>
            {notes.length ? `${todayCount} today · ${lateCount} late · ${notes.length} under revision` : 'Notes you revise come back here on their days'}
          </T>
        </View>

        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.strip}>
          {strip.map((d, i) => {
            const on = picked === d.day;
            const isToday = i === 0;
            const dots = [...Array(Math.min(3, d.late)).fill(color.red), ...Array(Math.max(0, Math.min(3 - Math.min(3, d.late), d.due))).fill(color.yellowDeep)];
            const wd = isToday ? 'Today' : WEEKDAYS_SHORT[parseYmd(d.day).getDay()];
            return (
              <Pressable
                key={d.day}
                onPress={() => {
                  tick();
                  setPicked(on ? null : d.day);
                }}
                accessibilityRole="button"
                accessibilityState={{ selected: on }}
                accessibilityLabel={`${wd} ${parseYmd(d.day).getDate()}: ${d.due + d.late} to revise`}
                style={[s.day, isToday && s.dayToday, on && s.dayOn]}
              >
                <T v="foot" c={on ? color.white : color.ink2} style={s.dayName}>
                  {wd}
                </T>
                <T v="body" c={on ? color.white : color.ink} style={s.dayNum}>
                  {parseYmd(d.day).getDate()}
                </T>
                <View style={s.dots}>
                  {dots.map((c, k) => (
                    <View key={k} style={[s.dotSmall, { backgroundColor: c }]} />
                  ))}
                </View>
              </Pressable>
            );
          })}
        </ScrollView>
        {picked ? (
          <View style={s.pickedLine}>
            <T v="foot" c={color.ink2}>
              Only {picked === day ? 'today and late' : fmtDate(picked, now)}
            </T>
            <Pressable onPress={() => setPicked(null)} hitSlop={8} accessibilityRole="button">
              <T v="sub" c="#8A6400" style={s.medium}>
                Show all
              </T>
            </Pressable>
          </View>
        ) : null}

        {groups.map((g) => (
          <View key={g.key}>
            <T v="sub" c={g.ink} style={s.section}>
              {g.title}
              <T v="sub" c={color.ink2} style={s.regular}>
                {g.sub}
              </T>
            </T>
            {g.notes.map((n) => {
              const all = n.schedule ? revisionDates(n.revise, n.schedule, now, 3) : revisionDates(n.revise, null, now, 0);
              const parts = n.schedule ? gapsParts(n.schedule) : { numbers: '', rest: 'Its plan is gone' };
              const act = n.due !== null && n.due <= day;
              return (
                <View key={n.id} style={s.row} ref={hold.ref(n.id)} collapsable={false}>
                  <Pressable onPress={() => openNote(n)} onLongPress={() => hold.show(n.id)} style={s.rowHead} accessibilityRole="button">
                    <T v="body" style={s.rowTitle} numberOfLines={1}>
                      {n.title}
                    </T>
                    {n.folder ? (
                      <T v="foot" c={color.ink2} numberOfLines={1} style={s.folder}>
                        {n.folder}
                      </T>
                    ) : null}
                  </Pressable>
                  <Pressable
                    onPress={() => setDates(n.id)}
                    onLongPress={() => hold.show(n.id)}
                    accessibilityRole="button"
                    accessibilityLabel={`Revision dates of ${n.title}`}
                    style={s.rowDates}
                  >
                    <DateRow dates={rowDates(all)} at={now} />
                    <T v="foot" c={color.ink2} style={s.gaps}>
                      <T v="foot" style={s.numbers}>
                        {parts.numbers}
                      </T>
                      {parts.numbers ? ' ' : ''}
                      {parts.rest} · {stepLabel(n.revise, n.schedule, n.due)}
                    </T>
                  </Pressable>
                  {act ? (
                    <View style={s.actions}>
                      <Chip label="Done" icon="check" small onPress={() => mark(n, 'done')} selected />
                      <Chip label="Skip" small onPress={() => mark(n, 'skip')} />
                    </View>
                  ) : null}
                </View>
              );
            })}
          </View>
        ))}
        {data && !notes.length ? (
          <T v="sub" c={color.ink2} style={s.empty}>
            {data.plans
              ? 'No notes under revision yet. Open a note, tap ⋯ and Revise… to put it on a plan.'
              : 'No notes under revision yet. Start with Plans: make a plan (the gaps between revisions), then open a note, tap ⋯ and Revise…'}
          </T>
        ) : null}
        {data && notes.length && !groups.length ? (
          <T v="sub" c={color.ink2} style={s.empty}>
            Nothing due {picked === day ? 'today' : `on ${fmtDate(picked ?? addDays(day, 1), now)}`}.
          </T>
        ) : null}
      </ScrollView>
      <PopupMenu
        anchor={held ? hold.rectFor(held.id) : null}
        plain
        width={230}
        options={
          held
            ? [
                ...(held.due
                  ? [
                      { key: 'done' as const, label: 'Done', icon: 'check' as const },
                      { key: 'skip' as const, label: 'Skip', icon: 'skip-next-outline' as const },
                    ]
                  : []),
                { key: 'dates' as const, label: held.due ? 'Dates and plan' : 'Revise again', icon: 'calendar-sync' as const },
                { key: 'stop' as const, label: 'Stop revising', icon: 'close' as const, danger: true, dividerBefore: true },
              ]
            : []
        }
        onSelect={(k: RowAction) => held && run(held, k)}
        onClose={hold.close}
      />
      <PlansSheet visible={sheet === 'plans'} onClose={() => setSheet(null)} />
      <TimesSheet visible={sheet === 'times'} onClose={() => setSheet(null)} />
      <ReviseSheet noteId={dates} visible={dates !== null} onClose={() => setDates(null)} />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  header: {
    height: 56,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingLeft: 2,
    paddingRight: 4,
  },
  back: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingRight: 8 },
  headerRight: { flexDirection: 'row', alignItems: 'center' },
  textButton: { minHeight: 44, paddingHorizontal: 10, justifyContent: 'center' },
  iconButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  medium: { fontWeight: '500' },
  regular: { fontWeight: '400' },
  titleBox: { paddingHorizontal: SIDE, gap: 2 },
  strip: { gap: 6, paddingHorizontal: SIDE - 4, paddingTop: 14, paddingBottom: 6 },
  day: {
    width: 46,
    height: 66,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: color.line,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 1,
  },
  dayToday: { backgroundColor: color.yellowSoft, borderColor: color.yellowSoft },
  dayOn: { backgroundColor: color.ink, borderColor: color.ink },
  dayName: { fontSize: 11, lineHeight: 14, fontWeight: '500' },
  dayNum: { fontSize: 17, lineHeight: 22, fontWeight: '600' },
  dots: { flexDirection: 'row', gap: 3, height: 6 },
  dotSmall: { width: 6, height: 6, borderRadius: 3 },
  pickedLine: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: SIDE, paddingTop: 4 },
  section: { paddingHorizontal: SIDE, paddingTop: 18, paddingBottom: 2, fontWeight: '600' },
  row: { paddingHorizontal: SIDE, paddingTop: 8, paddingBottom: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  rowHead: { flexDirection: 'row', alignItems: 'baseline', gap: 10, minHeight: 36, paddingTop: 4 },
  rowTitle: { flex: 1, minWidth: 0, fontWeight: '600' },
  folder: { flexShrink: 0, maxWidth: 120 },
  rowDates: { paddingTop: 6 },
  gaps: { marginTop: 8 },
  numbers: { color: color.ink, fontWeight: '600' },
  actions: { flexDirection: 'row', gap: 8, marginTop: 10 },
  empty: { paddingHorizontal: SIDE, paddingTop: 24 },
});
