import { setStringAsync } from 'expo-clipboard';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Keyboard, Linking, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';

import { tick } from '../lib/haptics';
import { useUi } from '../lib/store';
import { QUIET_MENU } from '../notes/editor/protocol';
import { useKeyboardOverlap } from '../notes/keyboard';
import { hostOf } from '../notes/linkMeta';
import { PAGE_SCRIPT } from '../notes/web/pageScript';
import { useWebPage, type NoteTarget } from '../notes/web/useWebPage';
import { BAR_HEIGHT } from '../ui/BottomBar';
import { Sheet } from '../ui/controls';
import { FindBar } from '../ui/FindBar';
import { Icon, type IconName } from '../ui/Icon';
import { useReadingBarSpace } from '../ui/ReadAloud';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';
import { samePage } from './address';
import { AddressTyping } from './AddressTyping';
import { SavePageSheet } from './BookmarkSheets';
import { PageRow, ReadingChip, ROW, ROW_GAP } from './BrowserRow';
import { neighbourTab } from './lists';
import { findTab, useBrowser, type WebTab } from './store';

const DOT: Record<string, string> = {
  yellow: '#FFD640',
  green: '#7ED37A',
  blue: '#76A8FF',
  pink: '#FF93C2',
  purple: '#B79BFF',
};

/** Scrolled this far down, or back up, while reading: the bars go, or come back. */
const TURN = 40;

type Props = {
  tab: WebTab;
  /** In the Browser tab, with the tabs at the bottom under the row (they slide away while reading); else on top of a note */
  inTab: boolean;
  /** On screen now (Android Back is this page's only then) */
  active: boolean;
  /** Where ‹ goes from the tab's first page, for its label: "the start page", "Paddy notes" */
  backTo: string;
  /** ‹ (or Back) on the tab's first page */
  onLeave: () => void;
  target: NoteTarget | null;
  hl: string | null;
  /** Tabs in its group */
  count: number;
  onTabs: () => void;
  /** Swiped to the tab opened before or after this one */
  onSwitch: (id: string) => void;
  /** Closed from its menu: the tab to show now (the one looked at last), if any */
  onClosed: (next: string | null) => void;
};

/**
 * One tab's page, as in Safari: the page fills the screen and its row floats at the bottom (‹, the
 * site with ⋯ and ⟳, the tabs). While you read, the row shrinks to the site's name and, in the
 * Browser tab, the tabs at the bottom slide away; scroll back up a little or tap the name for both.
 * Our menu for selected words, highlights and Add to note work as before (useWebPage).
 */
export function WebTabPage({
  tab,
  inTab,
  active,
  backTo,
  onLeave,
  target,
  hl,
  count,
  onTabs,
  onSwitch,
  onClosed,
}: Props) {
  const insets = useSafeAreaInsets();
  const showToast = useUi((u) => u.showToast);
  const web = useRef<WebView<object>>(null);
  const [first] = useState(() => tab.url || 'about:blank');
  const [nav, setNav] = useState({ url: tab.url, title: tab.title, canGoBack: false, canGoForward: false });
  const bookmarks = useBrowser((st) => st.bookmarks);
  const [save, setSave] = useState<'bookmark' | 'note' | null>(null);
  const [progress, setProgress] = useState(0);
  const [menu, setMenu] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [typing, setTyping] = useState(false);
  const [finding, setFinding] = useState(false);
  const [findQ, setFindQ] = useState('');
  const [found, setFound] = useState({ index: 0, count: 0 });
  // Reading: in the Browser tab the app keeps it (the tabs at the bottom go too), else this page does.
  const [readingHere, setReadingHere] = useState(false);
  const barHidden = useUi((u) => u.barHidden);
  const reading = inTab ? barHidden : readingHere;
  const scroll = useRef({ anchor: 0, last: 0, quietUntil: 0 });
  const { box, overlap } = useKeyboardOverlap();
  const readingSpace = useReadingBarSpace();
  const {
    page: told,
    live,
    marks,
    missing,
    onMessage,
    send,
    addQuote,
    sheets,
  } = useWebPage({ web, target, hl, url: tab.url });
  // What the page says about itself (pages that change without loading too), else the navigation's.
  const page = { url: told.url || nav.url, title: told.title || nav.title };
  const host = hostOf(page.url);
  const marked = bookmarks.some((b) => samePage(b.url, page.url));

  const read = (v: boolean) => {
    if (v === reading) return;
    // The page changes size: its scrolling just after that isn't the reader's.
    scroll.current.quietUntil = Date.now() + 450;
    if (inTab) useUi.getState().setBarHidden(v);
    else setReadingHere(v);
  };

  // Leaving the page (the start page, another tab) brings the tabs at the bottom back.
  useEffect(
    () => () => {
      if (inTab) useUi.getState().setBarHidden(false);
    },
    [inTab],
  );

  const stopFind = () => {
    setFinding(false);
    setFindQ('');
    setFound({ index: 0, count: 0 });
    send({ cmd: 'find', q: '' });
    Keyboard.dismiss();
  };

  // Android Back: the find bar, then the page before, then (in the Browser tab) the start page, then out.
  const backRef = useRef<() => boolean>(() => false);
  useEffect(() => {
    backRef.current = () => {
      if (finding) {
        stopFind();
        return true;
      }
      if (nav.canGoBack) {
        web.current?.goBack();
        return true;
      }
      if (inTab) {
        onLeave();
        return true;
      }
      return false;
    };
  });
  useEffect(() => {
    if (!active) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => backRef.current());
    return () => sub.remove();
  }, [active]);

  const onNav = (n: WebViewNavigation) => {
    const title = n.title && !/^https?:/.test(n.title) ? n.title : '';
    setNav((p) => ({
      canGoBack: n.canGoBack,
      canGoForward: n.canGoForward,
      url: n.url || p.url,
      title: title || p.title,
    }));
    // The tab remembers the page it is on (for the list of tabs, and to open it again).
    if (/^https?:\/\//i.test(n.url)) useBrowser.getState().setTabPage(tab.id, n.url, title || nav.title);
    // A page that finished loading, with its own title: the Browser tab's Recently visited.
    if (!n.loading && /^https?:\/\//i.test(n.url) && title) useBrowser.getState().visit(n.url, title);
  };

  const onScroll = (e: { nativeEvent: { contentOffset: { y: number } } }) => {
    if (finding || menu) return;
    const y = e.nativeEvent.contentOffset.y;
    const r = scroll.current;
    if (Date.now() < r.quietUntil || y <= 30) {
      r.anchor = y;
      r.last = y;
      if (y <= 30) read(false);
      return;
    }
    // Turned round: count from where it turned.
    if ((y - r.last) * (r.last - r.anchor) < 0) r.anchor = r.last;
    r.last = y;
    if (y - r.anchor > TURN) read(true);
    else if (r.anchor - y > TURN) read(false);
  };

  const onMsg = (e: WebViewMessageEvent) => {
    const data = e.nativeEvent.data;
    if (data.startsWith('{"type":"web-find"')) {
      try {
        const m = JSON.parse(data) as { index: number; count: number };
        setFound({ index: m.index, count: m.count });
      } catch {
        // not ours
      }
      return;
    }
    onMessage(e);
  };

  const swipeTo = (dir: 1 | -1) => {
    const here = findTab(useBrowser.getState().groups, tab.id);
    const id = here ? neighbourTab(here.group.tabs, tab.id, dir) : null;
    tick();
    if (id) onSwitch(id);
  };

  const closeThis = () => {
    const st = useBrowser.getState();
    const before = { groups: st.groups, active: st.active, browserPage: st.browserPage };
    const rest = findTab(st.groups, tab.id)?.group.tabs.filter((t) => t.id !== tab.id) ?? [];
    const next = rest.reduce<WebTab | null>((b, t) => (!b || t.at > b.at ? t : b), null)?.id ?? null;
    // What shows next first, so no other tab loads in this one's place meanwhile.
    onClosed(next);
    useBrowser.getState().closeTab(tab.id);
    showToast('Tab closed', () => useBrowser.setState(before), 'close');
  };

  const act = (key: string) => {
    setMenu(false);
    const url = live.current.url || page.url;
    const isWeb = /^https?:\/\//i.test(url);
    switch (key) {
      case 'forward':
        web.current?.goForward();
        return;
      case 'bookmark':
      case 'note':
        if (isWeb) setSave(key);
        return;
      case 'share':
        Share.share({ message: url }).catch(() => {});
        return;
      case 'marks':
        setListOpen(true);
        return;
      case 'find':
        // Once the menu has gone, so the box can take the keyboard.
        setTimeout(() => setFinding(true), 250);
        return;
      case 'copy':
        setStringAsync(url)
          .then(() => showToast('Link copied', undefined, 'content-copy'))
          .catch(() => {});
        return;
      case 'phone':
        Linking.openURL(url).catch(() =>
          showToast('No app on this phone opens this page', undefined, 'alert-circle-outline'),
        );
        return;
      case 'close':
        closeThis();
        return;
    }
  };

  const quick: { key: string; label: string; icon: IconName; off?: boolean; on?: boolean }[] = [
    { key: 'forward', label: 'Forward', icon: 'arrow-right', off: !nav.canGoForward },
    { key: 'bookmark', label: marked ? 'Bookmarked' : 'Bookmark', icon: marked ? 'star' : 'star-outline', on: marked },
    { key: 'note', label: 'Save to note', icon: 'note-plus-outline' },
    { key: 'share', label: 'Share', icon: 'share-variant-outline' },
  ];
  const rows: { key: string; label: string; icon: IconName; danger?: boolean }[] = [
    ...(marks.length
      ? [{ key: 'marks', label: `Highlights on this page (${marks.length})`, icon: 'marker' as IconName }]
      : []),
    { key: 'find', label: 'Find on this page', icon: 'text-search' },
    { key: 'copy', label: 'Copy link', icon: 'content-copy' },
    { key: 'phone', label: 'Open in phone’s browser', icon: 'open-in-new' },
    { key: 'close', label: 'Close this tab', icon: 'close', danger: true },
  ];

  // The row sits above the tabs at the bottom (in the Browser tab) or the screen's edge; the page
  // stops above it, so nothing on the page hides behind it. Reading: the page takes the whole screen.
  const kb = active ? overlap : 0;
  const rowBottom = (inTab ? insets.bottom + BAR_HEIGHT : insets.bottom) + ROW_GAP + readingSpace;
  const controls = rowBottom + ROW + 8;
  const findBottom = kb > 0 ? kb : rowBottom;
  const webBottom = finding ? Math.max(controls, kb + ROW + 12) : Math.max(reading ? 0 : controls, kb);

  return (
    <View ref={box} style={[s.root, { paddingTop: insets.top }]}>
      <View style={[s.flex, { marginBottom: webBottom }]}>
        <WebView<object>
          ref={web}
          source={{ uri: first }}
          style={s.web}
          injectedJavaScript={PAGE_SCRIPT}
          menuItems={Platform.OS === 'android' ? QUIET_MENU : undefined}
          onMessage={onMsg}
          onScroll={onScroll}
          onLoadStart={() => {
            // A new page: the bars come back (and a search on the old one ends).
            read(false);
            if (finding) stopFind();
          }}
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
      </View>

      {finding ? (
        <View style={[s.findWrap, { bottom: findBottom }]}>
          <FindBar
            query={findQ}
            found={found}
            autoFocus
            placeholder="Find on this page"
            onChange={(q) => {
              setFindQ(q);
              send({ cmd: 'find', q, step: 0 });
            }}
            onStep={(step) => send({ cmd: 'find', q: findQ, step })}
            onClose={stopFind}
          />
        </View>
      ) : reading ? (
        <ReadingChip
          bottom={insets.bottom + 10}
          host={host}
          secure={page.url.startsWith('https:')}
          onPress={() => read(false)}
        />
      ) : (
        <PageRow
          bottom={rowBottom}
          host={host}
          secure={page.url.startsWith('https:')}
          progress={progress}
          backLabel={nav.canGoBack ? 'Back' : `Back to ${backTo}`}
          count={count}
          onBack={() => (nav.canGoBack ? web.current?.goBack() : onLeave())}
          onMenu={() => setMenu(true)}
          onType={() => setTyping(true)}
          onReload={() => web.current?.reload()}
          onTabs={onTabs}
          onSwipe={swipeTo}
        />
      )}

      <Sheet visible={menu} onClose={() => setMenu(false)}>
        <View style={s.sheetHead}>
          <T v="headline" numberOfLines={2}>
            {page.title || host}
          </T>
          <T v="foot" c={color.ink2} numberOfLines={1}>
            {page.url}
          </T>
        </View>
        <View style={s.quick}>
          {quick.map((q) => (
            <Pressable
              key={q.key}
              disabled={q.off}
              onPress={() => act(q.key)}
              style={({ pressed }) => [s.quickBtn, pressed && s.dim]}
              accessibilityRole="button"
              accessibilityLabel={q.label}
              accessibilityState={{ disabled: !!q.off, selected: !!q.on }}>
              <View style={[s.quickIcon, q.on && s.quickOn]}>
                <Icon name={q.icon} size={22} c={q.off ? color.ink3 : q.on ? color.yellowDeep : color.ink} />
              </View>
              <T v="cap" c={q.off ? color.ink3 : color.ink} numberOfLines={1}>
                {q.label}
              </T>
            </Pressable>
          ))}
        </View>
        <View style={s.rule} />
        {rows.map((x) => (
          <Pressable
            key={x.key}
            onPress={() => act(x.key)}
            style={({ pressed }) => [s.row, pressed && s.pressed]}
            accessibilityRole="button">
            <Icon name={x.icon} size={22} c={x.danger ? color.red : color.ink} />
            <T v="body" c={x.danger ? color.red : color.ink}>
              {x.label}
            </T>
          </Pressable>
        ))}
      </Sheet>

      <SavePageSheet
        visible={!!save}
        part={save ?? 'both'}
        onClose={() => setSave(null)}
        url={live.current.url || page.url}
        title={page.title}
      />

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

      {typing ? (
        <AddressTyping
          initial={page.url}
          onClose={() => setTyping(false)}
          onGo={(url) => {
            setTyping(false);
            // Typed on a page: it opens in this tab, as in any browser.
            web.current?.injectJavaScript(`location.href=${JSON.stringify(url)};true;`);
          }}
        />
      ) : null}
      {sheets}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  flex: { flex: 1 },
  web: { flex: 1, backgroundColor: color.bg },
  findWrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    paddingTop: 8,
    backgroundColor: color.bg,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderTopColor: color.line,
  },
  sheetHead: { paddingBottom: 8, gap: 2 },
  quick: { flexDirection: 'row', marginHorizontal: -12, paddingTop: 6, paddingBottom: 12 },
  quickBtn: { flex: 1, alignItems: 'center', gap: 6, paddingVertical: 4 },
  quickIcon: {
    width: 52,
    height: 52,
    borderRadius: 26,
    backgroundColor: color.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quickOn: { backgroundColor: color.yellowSoft },
  dim: { opacity: 0.6 },
  rule: { height: StyleSheet.hairlineWidth, backgroundColor: color.line, marginBottom: 4 },
  // Pressed rows light up edge to edge (the sheet itself is inset by SIDE).
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 16,
    minHeight: 52,
    marginHorizontal: -SIDE,
    paddingHorizontal: SIDE,
  },
  pressed: { backgroundColor: color.fill },
  list: { maxHeight: 460 },
  listIn: { paddingBottom: 8 },
  markRow: { flexDirection: 'row', alignItems: 'center', marginHorizontal: -SIDE },
  markText: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    paddingVertical: 10,
    paddingLeft: SIDE,
    paddingRight: 4,
  },
  markBtn: { width: 48, height: 48, alignItems: 'center', justifyContent: 'center' },
  dot: { width: 12, height: 12, borderRadius: 6, marginTop: 6 },
});
