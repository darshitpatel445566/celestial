import { useState } from 'react';
import { Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { tick } from '../lib/haptics';
import { useUi } from '../lib/store';
import { hostOf } from '../notes/linkMeta';
import { Group, SectionLabel } from '../notes/rows';
import { webHighlightPages } from '../notes/sql';
import { useNotesQuery, useRefreshOnFocus } from '../notes/store';
import { openInBrowserTab } from '../notes/web/openBrowser';
import { BAR_HEIGHT } from '../ui/BottomBar';
import { Icon } from '../ui/Icon';
import { useReadingBarSpace } from '../ui/ReadAloud';
import { TabHeader } from '../ui/TabHeader';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';
import { AddressTyping } from './AddressTyping';
import { BookmarkSheet, type BookmarkSheetState } from './BookmarkSheets';
import { ROW, ROW_GAP, StartRow } from './BrowserRow';
import { SiteIcon } from './SiteIcon';
import { useBrowser, type WebPage } from './store';

const RECENT = 5;

function ago(at: number): string {
  const min = Math.round((Date.now() - at) / 60000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} min ago`;
  const h = Math.round(min / 60);
  if (h < 24) return `${h} h ago`;
  return new Date(at).toLocaleDateString([], { day: 'numeric', month: 'short' });
}

function PageRow({
  page,
  line,
  first,
  onPress,
  onLongPress,
}: {
  page: WebPage;
  line: string;
  first: boolean;
  onPress: () => void;
  onLongPress?: () => void;
}) {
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

/**
 * The Browser tab's start page: your favourites (the bookmarks bar) and folders, pages visited
 * lately and pages you highlighted, with the address box and the tabs button floating at the bottom.
 * Pages open here, in the Browser tab, each in a new tab.
 */
export function StartPage({ count, onTabs }: { count: number; onTabs: () => void }) {
  const insets = useSafeAreaInsets();
  const bookmarks = useBrowser((st) => st.bookmarks);
  const folders = useBrowser((st) => st.folders);
  const history = useBrowser((st) => st.history);
  const [sheet, setSheet] = useState<BookmarkSheetState>(null);
  const [typing, setTyping] = useState(false);
  const onBar = bookmarks.filter((b) => !b.folder || !folders.some((f) => f.id === b.folder));
  const showToast = useUi((st) => st.showToast);
  useRefreshOnFocus();
  const { data: marked } = useNotesQuery('web-highlight-pages', (db) => webHighlightPages(db, 20));
  const rowBottom = insets.bottom + BAR_HEIGHT + ROW_GAP + useReadingBarSpace();

  const open = (url: string) => openInBrowserTab(url);
  const undoable = (text: string, before: Partial<ReturnType<typeof useBrowser.getState>>) =>
    showToast(text, () => useBrowser.setState(before), 'history');

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <TabHeader title="Browser" />
      <ScrollView contentContainerStyle={{ paddingBottom: rowBottom + ROW + 28 }}>
        <SectionLabel title="Favourites" />
        {onBar.length ? (
          <View style={s.grid}>
            {onBar.map((b) => (
              <Pressable
                key={b.url}
                onPress={() => {
                  tick();
                  open(b.url);
                }}
                onLongPress={() => {
                  tick();
                  setSheet({ kind: 'bookmark', url: b.url });
                }}
                style={({ pressed }) => [s.tile, pressed && s.dim]}
                accessibilityRole="link"
                accessibilityLabel={b.title || hostOf(b.url)}
                accessibilityHint="Hold to move or remove it">
                <View style={s.tileIcon}>
                  <SiteIcon url={b.url} size={30} />
                </View>
                <T v="cap" numberOfLines={1} style={s.tileText}>
                  {b.title || hostOf(b.url)}
                </T>
              </Pressable>
            ))}
          </View>
        ) : null}
        {folders.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={s.chips}>
            {folders.map((f) => (
              <Pressable
                key={f.id}
                onPress={() => {
                  tick();
                  setSheet({ kind: 'folder', id: f.id });
                }}
                onLongPress={() => setSheet({ kind: 'folder', id: f.id })}
                style={({ pressed }) => [s.chip, pressed && s.dim]}
                accessibilityRole="button"
                accessibilityLabel={`Folder ${f.name}`}>
                <Icon name="folder" size={20} c={color.yellowDeep} />
                <T v="subMedium">{f.name}</T>
                <T v="sub" c={color.ink2}>
                  {bookmarks.filter((b) => b.folder === f.id).length}
                </T>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
        {!onBar.length && !folders.length ? (
          <T v="foot" c={color.ink2} style={s.hint}>
            Bookmark a page from its ⋯ menu to see it here. Hold one to move or remove it.
          </T>
        ) : null}

        {history.length ? (
          <>
            <SectionLabel
              title="Recently visited"
              action="Clear"
              onAction={() => {
                const before = useBrowser.getState().history;
                useBrowser.getState().clearHistory();
                undoable('Recent pages cleared', { history: before });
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
                    undoable('Removed from Recently visited', { history: before });
                  }}
                />
              ))}
            </Group>
          </>
        ) : null}

        {marked?.length ? (
          <>
            <SectionLabel title="Pages you highlighted" icon="marker" />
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

      <StartRow bottom={rowBottom} count={count} onType={() => setTyping(true)} onTabs={onTabs} />
      {typing ? (
        <AddressTyping
          initial=""
          onClose={() => setTyping(false)}
          onGo={(url) => {
            setTyping(false);
            open(url);
          }}
        />
      ) : null}
      <BookmarkSheet state={sheet} onChange={setSheet} onOpen={open} />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  grid: { flexDirection: 'row', flexWrap: 'wrap', paddingHorizontal: SIDE - 8, rowGap: 14 },
  tile: { width: '25%', alignItems: 'center', gap: 6, paddingVertical: 2, borderRadius: 14 },
  tileIcon: {
    width: 60,
    height: 60,
    borderRadius: 16,
    backgroundColor: color.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  tileText: { maxWidth: 76, textAlign: 'center' },
  chips: { paddingHorizontal: SIDE, paddingTop: 18, paddingBottom: 4, gap: 10 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    height: 40,
    paddingLeft: 10,
    paddingRight: 14,
    borderRadius: 20,
    backgroundColor: color.yellowSoft,
  },
  dim: { opacity: 0.6 },
  hint: { paddingHorizontal: SIDE },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 16, paddingVertical: 12 },
  rule: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: color.line },
  pressed: { backgroundColor: color.fill },
});
