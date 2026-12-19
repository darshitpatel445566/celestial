import { setStringAsync } from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewNavigation } from 'react-native-webview';

import { samePage } from '../browser/address';
import { SavePageSheet } from '../browser/BookmarkSheets';
import { findTab, useBrowser, type WebTab } from '../browser/store';
import { TabsCount, TabSwitcher } from '../browser/TabSwitcher';
import { useUi } from '../lib/store';
import { QUIET_MENU } from '../notes/editor/protocol';
import { hostOf } from '../notes/linkMeta';
import { PAGE_SCRIPT } from '../notes/web/pageScript';
import { useWebPage } from '../notes/web/useWebPage';
import { Sheet } from '../ui/controls';
import { Icon, type IconName } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';

type Params = {
  /** The tab to show (openBrowser opens each page in a new one) */
  tab?: string;
  /** `tabs`: open with the list of tabs showing (the Browser tab's tabs button) */
  view?: string;
  /** What Back goes to */
  from?: string;
  /** The note this page was opened from (Add to note puts quotes there) */
  note?: string;
  /**
   * Where in that note: `lb:<address>` (under its link box), `link:<address>` (under the line with
   * the link) or `lookup` (under the line looked up from)
   */
  anchor?: string;
  /** A highlight to scroll to (from a quote's source line) */
  hl?: string;
};

const DOT: Record<string, string> = { yellow: '#FFD640', green: '#7ED37A', blue: '#76A8FF', pink: '#FF93C2', purple: '#B79BFF' };

/**
 * Celestial's own browser: a web page full screen, with our menu for selected words (highlight in
 * five colours, Note, Copy, Look up, Add to note, Share; the same as in PDFs and the Look up sheet).
 * Highlights (and their notes) are kept for the page and come back when it is opened here again;
 * Add to note puts the words as a quote into the note the page was opened from (under its link box
 * or link), or into a note picked here.
 */
export default function Browse() {
  const params = useLocalSearchParams<Params>();
  const [tabId, setTabId] = useState<string | null>(() => params.tab ?? null);
  const [switcher, setSwitcher] = useState(params.view === 'tabs');
  const [target] = useState(() => (params.note ? { noteId: params.note, anchor: params.anchor ?? null } : null));
  const groups = useBrowser((st) => st.groups);
  const active = useBrowser((st) => st.active);
  const group = groups.find((g) => g.id === active) ?? groups[0];
  // The tab asked for; once it is closed, the one its group shows now. Only this one is loaded.
  const shown = findTab(groups, tabId) ?? findTab(groups, group?.current);
  const shownId = shown?.tab.id ?? null;
  useEffect(() => {
    if (shownId) useBrowser.getState().showTab(shownId);
  }, [shownId]);
  return (
    <View style={s.root}>
      {shown ? (
        <TabPage
          key={shown.tab.id}
          tab={shown.tab}
          from={params.from ?? 'Back'}
          // Quotes from this page go to the note it was opened from (only the tab opened from there).
          target={shown.tab.id === params.tab ? target : null}
          hl={shown.tab.id === params.tab ? (params.hl ?? null) : null}
          count={group?.tabs.length ?? 0}
          onTabs={() => setSwitcher(true)}
        />
      ) : null}
      <TabSwitcher
        visible={switcher}
        currentId={shownId}
        onPick={(id) => {
          setTabId(id);
          setSwitcher(false);
        }}
        onClose={() => {
          setSwitcher(false);
          if (!shown) router.back();
        }}
      />
    </View>
  );
}

/** One tab's page: the page itself, and its bar (close, title, bookmark, tabs, more). */
function TabPage({
  tab,
  from,
  target,
  hl,
  count,
  onTabs,
}: {
  tab: WebTab;
  from: string;
  target: { noteId: string; anchor: string | null } | null;
  hl: string | null;
  count: number;
  onTabs: () => void;
}) {
  const insets = useSafeAreaInsets();
  const showToast = useUi((u) => u.showToast);
  const web = useRef<WebView<object>>(null);
  const [first] = useState(() => tab.url || 'about:blank');
  const [nav, setNav] = useState({ url: tab.url, title: tab.title, canGoBack: false });
  const bookmarks = useBrowser((st) => st.bookmarks);
  const [save, setSave] = useState(false);
  const [progress, setProgress] = useState(0);
  const [menu, setMenu] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const { page: told, live, marks, missing, onMessage, send, addQuote, sheets } = useWebPage({
    web,
    target,
    hl,
    url: tab.url,
  });
  // What the page says about itself (pages that change without loading too), else the navigation's.
  const page = { url: told.url || nav.url, title: told.title || nav.title };

  // Android Back: the page before, then out.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (nav.canGoBack) {
        web.current?.goBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [nav.canGoBack]);

  const onNav = (n: WebViewNavigation) => {
    setNav((p) => ({ ...p, canGoBack: n.canGoBack, url: n.url || p.url, title: n.title && !/^https?:/.test(n.title) ? n.title : p.title }));
    // The tab remembers the page it is on (for the list of tabs, and to open it again).
    if (/^https?:\/\//i.test(n.url)) useBrowser.getState().setTabPage(tab.id, n.url, n.title && !/^https?:/.test(n.title) ? n.title : nav.title);
    // A page that finished loading, with its own title: the Browser tab's Recent.
    if (!n.loading && /^https?:\/\//i.test(n.url) && n.title && !/^https?:/.test(n.title)) useBrowser.getState().visit(n.url, n.title);
  };

  const act = (key: string) => {
    setMenu(false);
    const url = live.current.url || page.url;
    switch (key) {
      case 'marks':
        setListOpen(true);
        return;
      case 'phone':
        Linking.openURL(url).catch(() => showToast('No app on this phone opens this page', undefined, 'alert-circle-outline'));
        return;
      case 'copy':
        setStringAsync(url)
          .then(() => showToast('Link copied', undefined, 'content-copy'))
          .catch(() => {});
        return;
      case 'share':
        Share.share({ message: url }).catch(() => {});
        return;
      case 'reload':
        web.current?.reload();
        return;
    }
  };

  const rows: { key: string; label: string; icon: IconName }[] = [
    ...(marks.length ? [{ key: 'marks', label: `Highlights on this page (${marks.length})`, icon: 'marker' as IconName }] : []),
    { key: 'phone', label: 'Open in phone’s browser', icon: 'open-in-new' },
    { key: 'copy', label: 'Copy link', icon: 'content-copy' },
    { key: 'share', label: 'Share', icon: 'share-variant-outline' },
    { key: 'reload', label: 'Reload', icon: 'refresh' },
  ];

  const host = hostOf(page.url);
  const marked = bookmarks.some((b) => samePage(b.url, page.url));
  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable
          onPress={() => router.back()}
          style={s.iconBtn}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Close, back to ${from || 'the note'}`}>
          <Icon name="close" size={26} c={color.ink} />
        </Pressable>
        <View style={s.titleBox}>
          <T v="subMedium" numberOfLines={1}>
            {page.title || host}
          </T>
          {page.title ? (
            <T v="foot" c={color.ink2} numberOfLines={1}>
              {host}
            </T>
          ) : null}
        </View>
        <Pressable
          onPress={() => {
            if (/^https?:\/\//i.test(live.current.url || page.url)) setSave(true);
          }}
          style={s.iconBtn}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={marked ? 'Bookmarked: move it, or save the link to a note' : 'Bookmark this page or save it to a note'}>
          <Icon name={marked ? 'star' : 'star-outline'} size={24} c={marked ? color.yellowDeep : color.ink} />
        </Pressable>
        <Pressable onPress={onTabs} style={s.iconBtn} hitSlop={6} accessibilityRole="button" accessibilityLabel={`${count} tabs: show them all`}>
          <TabsCount count={count} />
        </Pressable>
        <Pressable onPress={() => setMenu(true)} style={s.iconBtn} hitSlop={6} accessibilityRole="button" accessibilityLabel="More">
          <Icon name="dots-horizontal" size={24} c={color.ink} />
        </Pressable>
      </View>
      <View style={s.progressTrack}>
        {progress > 0 && progress < 1 ? <View style={[s.progress, { width: `${Math.round(progress * 100)}%` }]} /> : null}
      </View>
      <WebView<object>
        ref={web}
        source={{ uri: first }}
        style={s.web}
        injectedJavaScript={PAGE_SCRIPT}
        menuItems={Platform.OS === 'android' ? QUIET_MENU : undefined}
        onMessage={onMessage}
        onLoadProgress={(e) => setProgress(e.nativeEvent.progress)}
        onNavigationStateChange={onNav}
        onShouldStartLoadWithRequest={(r) => {
          if (/^(https?|about|data|blob):/i.test(r.url)) return true;
          // mailto:, tel:, WhatsApp, Play Store, other apps' links: their apps.
          Linking.openURL(r.url).catch(() => {});
          return false;
        }}
        setSupportMultipleWindows={false}
        javaScriptEnabled
        domStorageEnabled
        allowsInlineMediaPlayback
        allowsBackForwardNavigationGestures
        pullToRefreshEnabled
      />
      <SavePageSheet visible={save} onClose={() => setSave(false)} url={live.current.url || page.url} title={page.title} />
      <Sheet visible={menu} onClose={() => setMenu(false)}>
        <View style={s.sheetHead}>
          <T v="headline" numberOfLines={2}>
            {page.title || host}
          </T>
          <T v="foot" c={color.ink2} numberOfLines={1}>
            {page.url}
          </T>
        </View>
        {rows.map((x) => (
          <Pressable key={x.key} onPress={() => act(x.key)} style={({ pressed }) => [s.row, pressed && s.pressed]} accessibilityRole="button">
            <Icon name={x.icon} size={22} c={color.ink} />
            <T v="body">{x.label}</T>
          </Pressable>
        ))}
      </Sheet>
      <Sheet visible={listOpen} onClose={() => setListOpen(false)} title="Highlights on this page">
        <ScrollView style={s.list} contentContainerStyle={s.listIn}>
          {marks.map((h) => (
            <View key={h.id} style={s.markRow}>
              <Pressable
                style={({ pressed }) => [s.markText, pressed && s.pressed]}
                onPress={() => {
                  setListOpen(false);
                  send({ cmd: 'scrollTo', id: h.id });
                }}
                accessibilityRole="button"
                accessibilityLabel={`Go to: ${h.quote}`}>
                <View style={[s.dot, { backgroundColor: DOT[h.color] ?? DOT.yellow }]} />
                <View style={s.flex}>
                  <T v="body" numberOfLines={3}>
                    {h.quote}
                  </T>
                  {missing.includes(h.id) ? (
                    <T v="foot" c={color.ink2}>
                      Not found on the page now
                    </T>
                  ) : null}
                </View>
              </Pressable>
              <Pressable
                onPress={() => {
                  setListOpen(false);
                  addQuote(h);
                }}
                style={s.markBtn}
                hitSlop={6}
                accessibilityRole="button"
                accessibilityLabel="Add to note">
                <Icon name="note-plus-outline" size={22} c={color.ink} />
              </Pressable>
            </View>
          ))}
        </ScrollView>
      </Sheet>
      {sheets}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: 4, paddingHorizontal: 6, minHeight: 52 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center', borderRadius: 22 },
  titleBox: { flex: 1, alignItems: 'center', paddingHorizontal: 4 },
  progressTrack: { height: 2, backgroundColor: color.line },
  progress: { height: 2, backgroundColor: color.blue },
  web: { flex: 1, backgroundColor: color.bg },
  sheetHead: { paddingHorizontal: SIDE, paddingVertical: 8, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52, paddingHorizontal: SIDE },
  pressed: { backgroundColor: color.fill },
  list: { maxHeight: 460 },
  listIn: { paddingBottom: 8 },
  markRow: { flexDirection: 'row', alignItems: 'center' },
  markText: { flex: 1, flexDirection: 'row', alignItems: 'flex-start', gap: 12, paddingVertical: 10, paddingLeft: SIDE, paddingRight: 4 },
  markBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 12, height: 12, borderRadius: 6, marginTop: 6 },
  flex: { flex: 1 },
});
