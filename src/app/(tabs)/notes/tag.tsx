import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { folderPath, sectionsOf } from '../../../notes/model';
import { NoteListRow, PickHeader, useNoteActions } from '../../../notes/noteActions';
import { GOLD_TEXT, SectionLabel } from '../../../notes/rows';
import { SidePanelButton } from '../../../notes/SidePanel';
import { listFolders, listTagged } from '../../../notes/sql';
import { useNotesQuery, useRefreshOnFocus } from '../../../notes/store';
import { AddButton, newNoteParams } from '../../../ui/AddMenu';
import { BAR_HEIGHT } from '../../../ui/BottomBar';
import { Icon } from '../../../ui/Icon';
import { T } from '../../../ui/Text';
import { color, SIDE } from '../../../ui/theme';

type Params = { tag: string; from?: string };

/** Every note with one #tag, from any folder, newest edit first (opened from the side panel). */
export default function TagScreen() {
  const { tag, from } = useLocalSearchParams<Params>();
  const insets = useSafeAreaInsets();
  useRefreshOnFocus();
  const { data } = useNotesQuery(`tag:${tag}`, async (db) => ({
    folders: await listFolders(db),
    notes: await listTagged(db, tag ?? ''),
  }));
  const folders = useMemo(() => data?.folders ?? [], [data]);
  const list = useMemo(() => data?.notes ?? [], [data]);
  const notes = useNoteActions({ notes: list, folders, scope: { kind: 'tag', tag: tag ?? '' } });
  const sections = useMemo(() => sectionsOf(list), [list]);
  const title = `#${tag ?? ''}`;

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      {notes.picking ? (
        <PickHeader actions={notes} />
      ) : (
        <View style={s.header}>
          <Pressable
            onPress={() => router.back()}
            style={s.back}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`Back to ${from || 'Notes'}`}>
            <Icon name="chevron-left" size={30} c={color.ink} />
            <T v="body" numberOfLines={1} style={s.backText}>
              {from || 'Notes'}
            </T>
          </Pressable>
          <SidePanelButton />
        </View>
      )}

      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + BAR_HEIGHT + 100 }}>
        <View style={s.titleBox}>
          <T v="title" c={GOLD_TEXT} numberOfLines={2}>
            {title}
          </T>
          <T v="foot" c={color.ink2}>
            {data ? `${list.length} ${list.length === 1 ? 'note' : 'notes'}` : ' '}
          </T>
        </View>
        {sections.map((sec) => (
          <View key={sec.title}>
            <SectionLabel title={sec.title} />
            <View style={s.topLine} />
            {sec.notes.map((n) => (
              <NoteListRow key={n.id} note={n} path={folderPath(folders, n.folderId)} from={title} actions={notes} />
            ))}
          </View>
        ))}
        {data && list.length === 0 ? (
          <T v="sub" c={color.ink2} style={s.empty}>
            No notes have {title} any more.
          </T>
        ) : null}
      </ScrollView>

      {notes.picking ? null : (
        <AddButton
          bottom={insets.bottom + BAR_HEIGHT + 16}
          onPick={(choice) => {
            if (choice === 'reminder' || choice === 'alarm') router.push({ pathname: '/edit', params: { kind: choice } });
            else router.push({ pathname: '/note', params: { from: title, ...newNoteParams(choice) } });
          }}
        />
      )}
      {notes.sheets}
      {notes.bar}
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
  back: { flexDirection: 'row', alignItems: 'center', minHeight: 44, maxWidth: 240, paddingRight: 8 },
  backText: { flexShrink: 1, marginLeft: -2 },
  titleBox: { paddingHorizontal: SIDE, gap: 2 },
  topLine: { height: StyleSheet.hairlineWidth, backgroundColor: color.line },
  empty: { paddingHorizontal: SIDE, paddingTop: 24 },
});
