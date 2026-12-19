import { router } from 'expo-router';
import { useState } from 'react';
import { Keyboard, Pressable, ScrollView, StyleSheet, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { addressOf } from '../../browser/address';
import { BookmarkSheet, type BookmarkSheetState } from '../../browser/BookmarkSheets';
import { SiteIcon } from '../../browser/SiteIcon';
import { TabsCount } from '../../browser/TabSwitcher';
import { useBrowser, type WebPage } from '../../browser/store';
import { useUi } from '../../lib/store';
import { hostOf } from '../../notes/linkMeta';
import { Group, SectionLabel } from '../../notes/rows';
import { webHighlightPages } from '../../notes/sql';
import { useNotesQuery, useRefreshOnFocus } from '../../notes/store';
import { openBrowser } from '../../notes/web/openBrowser';
import { BAR_HEIGHT } from '../../ui/BottomBar';
import { Icon } from '../../ui/Icon';
import { TabHeader } from '../../ui/TabHeader';
import { T } from '../../ui/Text';
import { color, SIDE } from '../../ui/theme';

const RECENT = 5;

function ago(at: number): string {
  const min = Math.round((Date.now() - at) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' });
}

function PageRow({ page, line, first, onPress, onLongPress }: { page: WebPage; line: string; first: boolean; onPress: () => void; onLongPress?: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [s.row, !first && s.rule, pressed && s.pressed]}
      accessibilityRole="link"
      accessibilityLabel={page.title || hostOf(page.url)}>
      <SiteIcon url={page.url} size={22} />
      <View style={s.flex}>
        <T v="body" numberOfLines={1}>
          {page.title || hostOf(page.url)}
        </T>
        <T v="foot" c={color.ink2} numberOfLines={1}>
          {line}
        </T>
      </View>
    </Pressable>
  );
}

/** The Browser tab: search or type an address, your bookmarks, recent pages and pages you highlighted. */
export default function BrowserTab() {
  const insets = useSafeAreaInsets();
  const { bookmarks, folders, history } = useBrowser();
  const [sheet, setSheet] = useState<BookmarkSheetState>(null);
  const onBar = bookmarks.filter((b) => !b.folder || !folders.some((f) => f.id === b.folder));
  const showToast = useUi((st) => st.showToast);
  const [typed, setTyped] = useState('');
  const tabCount = useBrowser((st) => (st.groups.find((g) => g.id === st.active) ?? st.groups[0])?.tabs.length ?? 0);
  useRefreshOnFocus();
  const { data: marked } = useNotesQuery('web-highlight-pages', (db) => webHighlightPages(db, 20));

  const open = (url: string) => openBrowser({ url, from: 'Browser' });
  const go = () => {
    const url = addressOf(typed);
    if (!url) return;
    Keyboard.dismiss();
    setTyped('');
    open(url);
  };
  const undoable = (text: string, before: Partial<ReturnType<typeof useBrowser.getState>>, icon: 'history') =>
    showToast(text, () => useBrowser.setState(before), icon);

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <TabHeader
        title="Browser"
        actions={
          <Pressable
            onPress={() => router.push({ pathname: '/browse', params: { view: 'tabs', from: 'Browser' } })}
            hitSlop={6}
            style={({ pressed }) => [s.tabsBtn, pressed && s.pressed]}
            accessibilityRole="button"
            accessibilityLabel={`${tabCount} tabs: show them all`}>
            <TabsCount count={tabCount} />
          </Pressable>
        }
      />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: insets.bottom + BAR_HEIGHT + 40 }}>
        <View style={s.box}>
          <Icon name="magnify" size={22} c={color.ink2} />
          <TextInput
            value={typed}
            onChangeText={setTyped}
            onSubmitEditing={go}
            placeholder="Search or type an address"
            placeholderTextColor={color.ink3}
            returnKeyType="go"
            keyboardType="web-search"
            autoCapitalize="none"
            autoCorrect={false}
            style={s.input}
            accessibilityLabel="Search or type an address"
          />
          {typed ? (
            <Pressable onPress={() => setTyped('')} hitSlop={10} accessibilityRole="button" accessibilityLabel="Clear">
              <Icon name="close-circle" size={20} c={color.ink3} />
            </Pressable>
          ) : null}
        </View>

        <SectionLabel title="Bookmarks" />
        {bookmarks.length || folders.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.bar}>
            {folders.map((f) => (
              <Pressable
                key={f.id}
                onPress={() => setSheet({ kind: 'folder', id: f.id })}
                onLongPress={() => setSheet({ kind: 'folder', id: f.id })}
                style={({ pressed }) => [s.tile, pressed && s.pressed]}
                accessibilityRole="button"
                accessibilityLabel={`Folder ${f.name}`}>
                <View style={[s.tileIcon, s.folderIcon]}>
                  <Icon name="folder" size={28} c={color.yellowDeep} />
                </View>
                <T v="foot" numberOfLines={1} style={s.tileText}>
                  {f.name} · {bookmarks.filter((b) => b.folder === f.id).length}
                </T>
              </Pressable>
            ))}
            {onBar.map((b) => (
              <Pressable
                key={b.url}
                onPress={() => open(b.url)}
                onLongPress={() => setSheet({ kind: 'bookmark', url: b.url })}
                style={({ pressed }) => [s.tile, pressed && s.pressed]}
                accessibilityRole="link"
                accessibilityLabel={b.title || hostOf(b.url)}
                accessibilityHint="Hold to move or remove it">
                <View style={s.tileIcon}>
                  <SiteIcon url={b.url} size={28} />
                </View>
                <T v="foot" numberOfLines={1} style={s.tileText}>
                  {b.title || hostOf(b.url)}
                </T>
              </Pressable>
            ))}
          </ScrollView>
        ) : (
          <T v="foot" c={color.ink2} style={s.hint}>
            Tap ☆ at the top of a page to save it here or in a folder. Hold a bookmark to move or remove it.
          </T>
        )}

        {history.length ? (
          <>
            <SectionLabel
              title="Recent"
              action="Clear"
              onAction={() => {
                const before = useBrowser.getState().history;
                useBrowser.getState().clearHistory();
                undoable('Recent pages cleared', { history: before }, 'history');
              }}
            />
            <Group>
              {history.slice(0, RECENT).map((p, i) => (
                <PageRow
                  key={p.url}
                  page={p}
                  first={i === 0}
                  line={`${hostOf(p.url)} · ${ago(p.at)}`}
                  onPress={() => open(p.url)}
                  onLongPress={() => {
                    const before = useBrowser.getState().history;
                    useBrowser.getState().forget(p.url);
                    undoable('Removed from Recent', { history: before }, 'history');
                  }}
                />
              ))}
            </Group>
          </>
        ) : null}

        {marked?.length ? (
          <>
            <SectionLabel title="Highlighted" icon="marker" />
            <Group>
              {marked.map((p, i) => (
                <PageRow
                  key={p.url}
                  page={p}
                  first={i === 0}
                  line={`${hostOf(p.url)} · ${p.count} ${p.count === 1 ? 'highlight' : 'highlights'}`}
                  onPress={() => open(p.url)}
                />
              ))}
            </Group>
          </>
        ) : null}
      </ScrollView>
      <BookmarkSheet state={sheet} onChange={setSheet} onOpen={open} />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  box: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginHorizontal: SIDE,
    marginTop: 4,
    paddingHorizontal: 14,
    height: 48,
    borderRadius: 24,
    backgroundColor: color.fill,
  },
  input: { flex: 1, fontSize: 16, color: color.ink, paddingVertical: 0 },
  bar: { paddingHorizontal: SIDE - 6, gap: 4 },
  tile: { width: 76, alignItems: 'center', paddingVertical: 6, borderRadius: 14 },
  tileIcon: { width: 52, height: 52, borderRadius: 16, backgroundColor: color.fill, alignItems: 'center', justifyContent: 'center' },
  tileText: { marginTop: 6, maxWidth: 70, textAlign: 'center' },
  folderIcon: { backgroundColor: color.yellowSoft },
  hint: { paddingHorizontal: SIDE },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  pressed: { backgroundColor: color.fill },
  tabsBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
});
