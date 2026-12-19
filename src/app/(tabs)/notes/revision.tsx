import { router, useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { today } from '../../../lib/dates';
import { tick } from '../../../lib/haptics';
import { logProblem } from '../../../lib/problems';
import { useUi } from '../../../lib/store';
import { describe, dueLabel, nextLabel, standingOf } from '../../../notes/revision';
import { getRevise, listPlans, listRevising, markRevision, setRevise, type RevisingNote } from '../../../notes/revisionDb';
import { clearShownRevision } from '../../../notes/revisionReminders';
import { PlansSheet, ReviseSheet, TimesSheet } from '../../../notes/RevisionSheets';
import { NoteRow } from '../../../notes/rows';
import { SidePanelButton } from '../../../notes/SidePanel';
import { changeNotes, useNotesQuery, useRefreshOnFocus } from '../../../notes/store';
import { BAR_HEIGHT } from '../../../ui/BottomBar';
import { Chip } from '../../../ui/controls';
import { Icon } from '../../../ui/Icon';
import { PopupMenu, useAnchor } from '../../../ui/popups';
import { T } from '../../../ui/Text';
import { color, SIDE } from '../../../ui/theme';

type RowAction = 'done' | 'skip' | 'plan' | 'stop';

/**
 * Revision: every note under revision, late ones first, then today's, then what's coming, then the
 * ones whose schedule has ended. Done or Skip moves a note to its next date; tap one to read it.
 */
export default function RevisionScreen() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  const insets = useSafeAreaInsets();
  useRefreshOnFocus();
  const { data } = useNotesQuery('revision', async (db) => ({ notes: await listRevising(db), plans: (await listPlans(db)).length }));
  const [sheet, setSheet] = useState<'plans' | 'times' | null>(null);
  const [revising, setRevising] = useState<string | null>(null);
  const hold = useAnchor<string>();
  const held = data?.notes.find((n) => n.id === hold.openKey) ?? null;

  const now = new Date();
  const day = today(now);
  const notes = data?.notes ?? [];
  const groups: [string, RevisingNote[]][] = [
    ['Late', notes.filter((n) => standingOf(n.due, day) === 'late')],
    ['Today', notes.filter((n) => standingOf(n.due, day) === 'today')],
    ['Coming up', notes.filter((n) => standingOf(n.due, day) === 'later')],
    ['Finished', notes.filter((n) => standingOf(n.due, day) === 'finished')],
  ];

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
    else if (k === 'plan') setRevising(n.id);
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

  const pathOf = (n: RevisingNote) => {
    const what = n.planName || (n.schedule ? describe(n.schedule) : 'Its own schedule');
    const where = n.folder ? `${n.folder} · ` : '';
    return n.due ? `${where}${what} · ${nextLabel(n.revise)}` : `${where}${what} · ${n.revise.done} done`;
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
        <SidePanelButton />
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + BAR_HEIGHT + 40 }}>
        <View style={s.titleBox}>
          <T v="title">Revision</T>
          <T v="foot" c={color.ink2}>
            Notes come back on their plan. Done or Skip moves one to its next date. To start, open a note → ⋯ → Revise…
          </T>
          <View style={s.chips}>
            <Chip label="Plans" icon="format-list-numbered" small onPress={() => setSheet('plans')} />
            <Chip label="Reminder times" icon="clock-outline" small onPress={() => setSheet('times')} />
          </View>
        </View>
        <View style={s.gap} />
        {groups.map(([label, list]) =>
          list.length ? (
            <View key={label}>
              <T v="footMedium" c={label === 'Late' ? color.red : color.ink2} style={s.section}>
                {label}
              </T>
              {list.map((n) => (
                <View key={n.id}>
                  <NoteRow
                    title={n.title}
                    date={dueLabel(n.due, now)}
                    dateColor={label === 'Late' ? color.red : color.ink}
                    preview={n.preview}
                    path={pathOf(n)}
                    rowRef={hold.ref(n.id)}
                    onPress={() => {
                      tick();
                      router.push({ pathname: '/note', params: { id: n.id, from: 'Revision' } });
                    }}
                    onLongPress={() => hold.show(n.id)}
                  />
                  {label === 'Late' || label === 'Today' ? (
                    <View style={s.actions}>
                      <Chip label="Done" icon="check" small onPress={() => mark(n, 'done')} />
                      <Chip label="Skip" icon="skip-next-outline" small onPress={() => mark(n, 'skip')} />
                    </View>
                  ) : null}
                </View>
              ))}
            </View>
          ) : null
        )}
        {data && !notes.length ? (
          <T v="sub" c={color.ink2} style={s.empty}>
            {data.plans
              ? 'No notes under revision yet. Open a note, tap ⋯ and Revise… to put it on a plan.'
              : 'No notes under revision yet. Start with Plans: make a plan (the gaps between revisions), then open a note, tap ⋯ and Revise…'}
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
                { key: 'plan' as const, label: held.due ? 'Change plan' : 'Revise again', icon: 'calendar-sync' as const },
                { key: 'stop' as const, label: 'Stop revising', icon: 'close' as const, danger: true, dividerBefore: true },
              ]
            : []
        }
        onSelect={(k: RowAction) => held && run(held, k)}
        onClose={hold.close}
      />
      <PlansSheet visible={sheet === 'plans'} onClose={() => setSheet(null)} />
      <TimesSheet visible={sheet === 'times'} onClose={() => setSheet(null)} />
      <ReviseSheet noteId={revising} visible={revising !== null} onClose={() => setRevising(null)} />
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
    paddingRight: 8,
  },
  back: { flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingRight: 8 },
  titleBox: { paddingHorizontal: SIDE, gap: 2 },
  chips: { flexDirection: 'row', gap: 8, marginTop: 10 },
  gap: { height: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  section: { paddingHorizontal: SIDE, paddingTop: 18, paddingBottom: 4 },
  actions: { flexDirection: 'row', gap: 8, paddingHorizontal: SIDE, paddingBottom: 12, marginTop: -4 },
  empty: { paddingHorizontal: SIDE, paddingTop: 24 },
});
