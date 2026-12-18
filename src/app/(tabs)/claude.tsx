import { router, useFocusEffect } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { ActivityIndicator, Pressable, RefreshControl, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { canConnectClaude, connectorLive, syncClaude, useClaude } from '../../claude/connector';
import { useUi } from '../../lib/store';
import { sectionsOf } from '../../notes/model';
import { NoteListRow, PickHeader, useNoteActions } from '../../notes/noteActions';
import { Group, GROUP_BG, PINNED_BG, SectionLabel } from '../../notes/rows';
import { CLAUDE_ID, listFolders, listNotes } from '../../notes/sql';
import { useNotesQuery, useRefreshOnFocus } from '../../notes/store';
import { BAR_HEIGHT } from '../../ui/BottomBar';
import { Button } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { TabHeader } from '../../ui/TabHeader';
import { T } from '../../ui/Text';
import { color, SIDE } from '../../ui/theme';

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

/** Pages Claude pushed, newest first. Tap: the page; swipe or hold: delete, move, pin, as with notes. */
export default function ClaudeTab() {
  const insets = useSafeAreaInsets();
  const { key, syncing, error, checkedAt } = useClaude();
  const [pulled, setPulled] = useState(false);
  useRefreshOnFocus();
  // Coming to the tab (a notification opens it too) looks for new pages, and again each minute while it's open.
  useFocusEffect(
    useCallback(() => {
      void syncClaude();
      const every = setInterval(() => void syncClaude(), 60_000);
      return () => clearInterval(every);
    }, [])
  );

  const { data } = useNotesQuery('claude-pages', async (db) => ({ folders: await listFolders(db), notes: await listNotes(db, [CLAUDE_ID]) }));
  const folders = useMemo(() => data?.folders ?? [], [data]);
  const notes = useNoteActions({ notes: data?.notes ?? [], folders, scope: { kind: 'folder', folderId: CLAUDE_ID } });
  const sections = useMemo(() => sectionsOf(data?.notes ?? [], { byDay: true, pinned: (n) => n.pinnedIn.includes(CLAUDE_ID) }), [data]);
  const count = data?.notes.length ?? 0;
  const linked = canConnectClaude() && key && connectorLive();

  // The button at the top: look now, and say what came of it.
  const refresh = () => {
    const toast = useUi.getState().showToast;
    if (!key) {
      toast('Add the connector key in Settings → Claude first.', undefined, 'key-outline');
      return;
    }
    void syncClaude().then((n) => {
      const problem = useClaude.getState().error;
      if (problem) toast(problem, undefined, 'alert-circle-outline');
      else if (n === 0) toast('No new pages.', undefined, 'check');
    });
  };

  const status = !canConnectClaude()
    ? 'Pages from Claude arrive in the phone app.'
    : !key
      ? 'Not connected yet.'
      : !connectorLive()
        ? 'Key saved. The connector goes live with the next update of the app.'
        : error ||
          (syncing ? 'Looking for new pages…' : checkedAt ? `${count} ${count === 1 ? 'page' : 'pages'} · checked ${clock(checkedAt)}` : ' ');

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      {notes.picking ? (
        <PickHeader actions={notes} />
      ) : (
        <TabHeader
          title="Claude"
          actions={
            canConnectClaude() ? (
              <Pressable
                onPress={refresh}
                disabled={syncing}
                hitSlop={6}
                style={({ pressed }) => [s.iconBtn, pressed && s.pressed]}
                accessibilityRole="button"
                accessibilityLabel="Check for new pages">
                {syncing ? <ActivityIndicator color={color.ink} /> : <Icon name="refresh" size={24} c={color.ink} />}
              </Pressable>
            ) : undefined
          }
        />
      )}
      <ScrollView
        contentContainerStyle={{ paddingBottom: insets.bottom + BAR_HEIGHT + 40 }}
        refreshControl={
          linked ? (
            <RefreshControl
              refreshing={pulled}
              colors={[color.ink]}
              onRefresh={() => {
                setPulled(true);
                void syncClaude().finally(() => setPulled(false));
              }}
            />
          ) : undefined
        }>
        <T v="foot" c={error ? color.red : color.ink2} style={s.status}>
          {status}
        </T>

        {sections.map((sec) => {
          const pinned = sec.title === 'Pinned';
          return (
            <View key={sec.title}>
              <SectionLabel title={sec.title} icon={pinned ? 'pin' : undefined} />
              <Group pinned={pinned}>
                {sec.notes.map((n) => (
                  <NoteListRow key={n.id} note={n} from="Claude" actions={notes} bg={pinned ? PINNED_BG : GROUP_BG} />
                ))}
              </Group>
            </View>
          );
        })}

        {data && count === 0 ? (
          canConnectClaude() && !key ? (
            <View style={s.empty}>
              <T v="sub" c={color.ink2}>
                Claude can make pages for you (a weekly revision, a summary, a dashboard) and push them here; you get a notification
                when one arrives. Add the connector key in Settings to start.
              </T>
              <Button label="Open Settings" kind="secondary" icon="cog-outline" onPress={() => router.push('/setup')} style={s.button} />
            </View>
          ) : (
            <T v="sub" c={color.ink2} style={s.empty}>
              No pages yet. Ask Claude to make one and push it to Celestial.
            </T>
          )
        ) : null}
      </ScrollView>
      {notes.sheets}
      {notes.bar}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  status: { paddingHorizontal: SIDE, paddingBottom: 4 },
  empty: { paddingHorizontal: SIDE, paddingTop: 20 },
  button: { alignSelf: 'flex-start', marginTop: 16 },
  iconBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center' },
  pressed: { backgroundColor: color.fill },
});
