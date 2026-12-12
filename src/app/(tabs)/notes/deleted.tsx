import { router, useLocalSearchParams } from 'expo-router';
import { useMemo } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tick } from '../../../lib/haptics';
import { displayTitle, previewOf } from '../../../notes/model';
import { NoteRow } from '../../../notes/rows';
import { SidePanelButton } from '../../../notes/SidePanel';
import { daysLeft, KEEP_DELETED_DAYS, listAllFolders, listDeleted, type NoteItem } from '../../../notes/sql';
import { useNotesQuery, useRefreshOnFocus } from '../../../notes/store';
import { BAR_HEIGHT } from '../../../ui/BottomBar';
import { Icon } from '../../../ui/Icon';
import { T } from '../../../ui/Text';
import { color, SIDE } from '../../../ui/theme';

/** Deleted notes wait here 30 days. Tap one to read it whole, then recover it or delete it for good. */
export default function DeletedScreen() {
  const { from } = useLocalSearchParams<{ from?: string }>();
  const insets = useSafeAreaInsets();
  useRefreshOnFocus();
  const { data } = useNotesQuery('deleted', async (db) => ({
    notes: await listDeleted(db),
    folders: await listAllFolders(db),
    now: Date.now(),
  }));
  const now = data?.now ?? 0;

  const fromOf = useMemo(() => {
    const all = data?.folders ?? [];
    const path = (id: string): string => {
      const names: string[] = [];
      let cur = all.find((f) => f.id === id);
      const seen = new Set<string>();
      while (cur && !seen.has(cur.id)) {
        seen.add(cur.id);
        names.unshift(cur.name);
        const parentId = cur.parentId;
        cur = parentId ? all.find((f) => f.id === parentId) : undefined;
      }
      return names.join(' › ');
    };
    return (n: NoteItem) => {
      const f = all.find((x) => x.id === n.folderId);
      return f ? `From ${path(f.id)}${f.deleted ? ' (deleted)' : ''}` : 'From a deleted folder';
    };
  }, [data]);

  const notes = data?.notes ?? [];

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable
          onPress={() => router.back()}
          style={s.back}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Back to ${from || 'Notes'}`}>
          <Icon name="chevron-left" size={30} c={color.ink} />
          <T v="body" numberOfLines={1}>
            {from || 'Notes'}
          </T>
        </Pressable>
        <SidePanelButton />
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + BAR_HEIGHT + 40 }}>
        <View style={s.titleBox}>
          <T v="title">Recently deleted</T>
          {notes.length ? (
            <T v="foot" c={color.ink2}>
              Notes stay here for {KEEP_DELETED_DAYS} days, then they’re gone for good. Tap one to read it before you
              recover it.
            </T>
          ) : null}
        </View>
        <View style={s.gap} />
        {notes.map((n) => {
          const left = daysLeft(n.deletedAt ?? now, now);
          return (
            <NoteRow
              key={n.id}
              title={displayTitle(n)}
              date={`${left} ${left === 1 ? 'day' : 'days'} left`}
              dateColor={left <= 3 ? color.red : color.ink}
              preview={previewOf(n)}
              path={fromOf(n)}
              onPress={() => {
                tick();
                router.push({ pathname: '/note', params: { id: n.id, deleted: '1', from: 'Recently deleted' } });
              }}
            />
          );
        })}
        {data && notes.length === 0 ? (
          <T v="sub" c={color.ink2} style={s.empty}>
            Nothing here. Notes you delete wait here for {KEEP_DELETED_DAYS} days.
          </T>
        ) : null}
      </ScrollView>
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
  gap: { height: 14, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: color.line },
  empty: { paddingHorizontal: SIDE, paddingTop: 24 },
});
