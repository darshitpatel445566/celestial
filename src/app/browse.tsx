import { getStringAsync, setStringAsync } from 'expo-clipboard';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState } from 'react';
import { BackHandler, Linking, Platform, Pressable, ScrollView, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';

import { tick } from '../lib/haptics';
import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { QUIET_MENU } from '../notes/editor/protocol';
import { hostOf } from '../notes/linkMeta';
import { uuid } from '../notes/model';
import { deliverToNote } from '../notes/noteInbox';
import {
  createNote,
  INBOX_ID,
  listWebHighlights,
  pageKey,
  putWebHighlight,
  recentNotes,
  removeWebHighlight,
  setWebHighlightColor,
  type NoteItem,
  type WebHighlight,
} from '../notes/sql';
import { changeNotes, notesDb } from '../notes/store';
import { PAGE_SCRIPT } from '../notes/web/pageScript';
import { webSource } from '../notes/web/openBrowser';
import { Sheet } from '../ui/controls';
import { Icon, type IconName } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';
import { openWebSearch } from '../ui/WebSearch';

type Params = {
  url?: string;
  /** What Back goes to */
  from?: string;
  /** The note this page was opened from (Add to note puts quotes there) */
  note?: string;
  /** Where in that note: `lb:<address>` (under its link box) or `link:<address>` (under the line with the link) */
  anchor?: string;
  /** A highlight to scroll to (from a quote's source line) */
  hl?: string;
};

/** What the page says to the app (pageScript.ts). */
type PageMessage =
  | { type: 'web-page'; url: string; title: string }
  | { type: 'web-new'; id: string; quote: string; prefix: string; suffix: string; color: string; then: 'none' | 'quote' }
  | { type: 'web-color'; id: string; color: string }
  | { type: 'web-remove'; id: string }
  | { type: 'web-quote'; id: string }
  | { type: 'web-copy' | 'web-lookup' | 'web-share'; text: string }
  | { type: 'web-paste' }
  | { type: 'web-missing'; ids: string[] };

const DOT: Record<string, string> = { yellow: '#FFD640', green: '#7ED37A', blue: '#76A8FF', pink: '#FF93C2', purple: '#B79BFF' };

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A highlight just made on the page, kept for that page. */
function newHighlight(m: { id: string; quote: string; prefix: string; suffix: string; color: string }, url: string, title: string): WebHighlight {
  return { id: m.id, url: pageKey(url), title, quote: m.quote, prefix: m.prefix, suffix: m.suffix, color: m.color, createdAt: Date.now() };
}

/** "— Paddy prices rise · agrowon.com" (just the site when the page has no title of its own). */
function sourceOf(h: WebHighlight): string {
  const site = hostOf(h.url);
  const title = h.title.trim();
  return title && title.toLowerCase() !== site.toLowerCase() ? `${title} · ${site}` : site;
}

/**
 * Celestial's own browser: a web page full screen, with our menu for selected words (highlight in
 * five colours, Add to note, Copy, Look up, Share). Highlights are kept for the page and come back
 * when it is opened here again; Add to note puts the words as a quote into the note the page was
 * opened from (under its link box or link), or into a note picked here.
 */
export default function Browse() {
  const params = useLocalSearchParams<Params>();
  const insets = useSafeAreaInsets();
  const showToast = useUi((u) => u.showToast);
  const web = useRef<WebView<object>>(null);
  const [first] = useState(() => params.url ?? 'about:blank');
  const [page, setPage] = useState({ url: params.url ?? '', title: '', canGoBack: false });
  const [progress, setProgress] = useState(0);
  const [menu, setMenu] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [marks, setMarks] = useState<WebHighlight[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  // Add to note with no note to go to yet: which one?
  const [picking, setPicking] = useState<WebHighlight | null>(null);
  const [recent, setRecent] = useState<NoteItem[]>([]);
  const live = useRef({ url: params.url ?? '', title: '', key: '' });
  const target = useRef<{ noteId: string; anchor: string | null; title?: string } | null>(
    params.note ? { noteId: params.note, anchor: params.anchor ?? null } : null
  );
  const scrollToHl = useRef(params.hl ?? null);

  const send = (c: object) => web.current?.injectJavaScript(`window.celWeb&&window.celWeb(${JSON.stringify(c)});true;`);

  const loadMarks = async (url: string) => {
    try {
      const list = await listWebHighlights(await notesDb(), url);
      setMarks(list);
      setMissing([]);
      send({ cmd: 'marks', items: list.map((h) => ({ id: h.id, quote: h.quote, prefix: h.prefix, suffix: h.suffix, color: h.color })) });
      const want = scrollToHl.current;
      if (want && list.some((h) => h.id === want)) {
        scrollToHl.current = null;
        setTimeout(() => send({ cmd: 'scrollTo', id: want }), 900);
      }
    } catch (e) {
      logProblem('Showing a page’s highlights', e);
    }
  };

  // Android Back: the page before, then out.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (page.canGoBack) {
        web.current?.goBack();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  }, [page.canGoBack]);

  const deliver = (t: { noteId: string; anchor: string | null; title?: string }, h: WebHighlight) => {
    deliverToNote(t.noteId, {
      cmd: 'quotes',
      of: t.anchor,
      items: [{ text: h.quote, source: sourceOf(h), src: webSource(h.id, h.url) }],
    });
    showToast(t.title ? `Added to “${t.title}”` : 'Added to the note', undefined, 'note-plus-outline');
  };

  const addQuote = (h: WebHighlight) => {
    if (target.current) deliver(target.current, h);
    else {
      setPicking(h);
      notesDb()
        .then((db) => recentNotes(db, 8))
        .then(setRecent)
        .catch(() => setRecent([]));
    }
  };

  /** Picked a note (or a new one) for this page's quotes; later ones go there without asking. */
  const pick = async (n: NoteItem | 'new') => {
    const h = picking;
    setPicking(null);
    if (!h) return;
    if (n !== 'new') {
      target.current = { noteId: n.id, anchor: null, title: n.title || 'the note' };
      deliver(target.current, h);
      return;
    }
    // A new note in Inbox, named after the page, with this quote in it.
    const id = uuid();
    const title = (live.current.title || hostOf(h.url)).slice(0, 120);
    const src = webSource(h.id, h.url);
    const source = sourceOf(h);
    const html = `<blockquote><p>${esc(h.quote)}</p><p data-qsrc="${esc(src)}">— ${esc(source)}</p></blockquote><p></p>`;
    try {
      await changeNotes((db) =>
        createNote(db, { id, folderId: INBOX_ID, font: 'sans', title, html, text: `${h.quote}\n— ${source}`, checks: 0, checked: 0 })
      );
      target.current = { noteId: id, anchor: null, title };
      showToast(`Added to a new note: “${title}”`, undefined, 'note-plus-outline');
    } catch (e) {
      logProblem('Making a note from a web page', e);
      showToast('Couldn’t make the note', undefined, 'alert-circle-outline');
    }
  };

  const onMessage = (e: WebViewMessageEvent) => {
    let m: PageMessage;
    try {
      m = JSON.parse(e.nativeEvent.data) as PageMessage;
    } catch {
      return;
    }
    const L = live.current;
    switch (m.type) {
      case 'web-page': {
        L.url = m.url;
        L.title = m.title;
        setPage((p) => ({ ...p, url: m.url, title: m.title }));
        const key = pageKey(m.url);
        if (key !== L.key) {
          L.key = key;
          void loadMarks(m.url);
        }
        return;
      }
      case 'web-new': {
        const h = newHighlight(m, L.url, L.title);
        tick();
        setMarks((list) => [...list, h]);
        void changeNotes((db) => putWebHighlight(db, h)).catch((err) => logProblem('Keeping a web highlight', err));
        if (m.then === 'quote') addQuote(h);
        return;
      }
      case 'web-color':
        setMarks((list) => list.map((h) => (h.id === m.id ? { ...h, color: m.color } : h)));
        void changeNotes((db) => setWebHighlightColor(db, m.id, m.color)).catch(() => {});
        return;
      case 'web-remove':
        setMarks((list) => list.filter((h) => h.id !== m.id));
        void changeNotes((db) => removeWebHighlight(db, m.id)).catch(() => {});
        return;
      case 'web-quote': {
        const h = marks.find((x) => x.id === m.id);
        if (h) addQuote(h);
        return;
      }
      case 'web-copy':
        setStringAsync(m.text)
          .then(() => showToast('Copied', undefined, 'content-copy'))
          .catch((err) => logProblem('Copying from a web page', err));
        return;
      case 'web-lookup':
        openWebSearch(m.text);
        return;
      case 'web-share':
        Share.share({ message: `“${m.text}”\n${L.url}` }).catch(() => {});
        return;
      case 'web-paste':
        getStringAsync()
          .then((text) => (text ? send({ cmd: 'insert', text }) : showToast('Nothing to paste', undefined, 'clipboard-outline')))
          .catch(() => {});
        return;
      case 'web-missing':
        setMissing(m.ids);
        return;
    }
  };

  const onNav = (n: WebViewNavigation) => {
    setPage((p) => ({ ...p, canGoBack: n.canGoBack, url: n.url || p.url, title: n.title && !/^https?:/.test(n.title) ? n.title : p.title }));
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
  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable
          onPress={() => router.back()}
          style={s.iconBtn}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={`Close, back to ${params.from || 'the note'}`}>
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
      <Sheet visible={!!picking} onClose={() => setPicking(null)} title="Add to which note?">
        <Pressable onPress={() => void pick('new')} style={({ pressed }) => [s.row, pressed && s.pressed]} accessibilityRole="button">
          <Icon name="note-plus-outline" size={22} c={color.ink} />
          <T v="body">New note</T>
        </Pressable>
        {recent.map((n) => (
          <Pressable key={n.id} onPress={() => void pick(n)} style={({ pressed }) => [s.row, pressed && s.pressed]} accessibilityRole="button">
            <Icon name="note-text-outline" size={22} c={color.ink2} />
            <T v="body" numberOfLines={1} style={s.flex}>
              {n.title || n.text.split('\n')[0] || 'Untitled note'}
            </T>
          </Pressable>
        ))}
      </Sheet>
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
