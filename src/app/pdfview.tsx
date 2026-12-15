import { setStringAsync } from 'expo-clipboard';
import { File } from 'expo-file-system';
import { router, useLocalSearchParams, useNavigation } from 'expo-router';
import * as Sharing from 'expo-sharing';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, BackHandler, Linking, Platform, Pressable, Share, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { tick } from '../lib/haptics';
import { isCancel, safeFileName, saveToPhone } from '../lib/phoneFolder';
import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { openInPhoneApp, outName, shareAttachment } from '../notes/attach';
import { QUIET_MENU, type HighlightNote } from '../notes/editor/protocol';
import { fileOf } from '../notes/files';
import { HighlightNoteSheet } from '../notes/HighlightNoteSheet';
import { deliverToNote } from '../notes/noteInbox';
import { pdfPieces, Pieces, writeOver } from '../notes/pdf/pdfFiles';
import { pdfViewerHtml } from '../notes/pdf/pdfViewerHtml';
import type { PdfCommand, PdfMessage, PdfSummary } from '../notes/pdf/protocol';
import { closedPdf, openingPdf } from '../notes/pdf/scanWords';
import { getAttachment, updateAttachment, type Attachment } from '../notes/sql';
import { changeNotes, notesDb } from '../notes/store';
import { Sheet } from '../ui/controls';
import { FindBar } from '../ui/FindBar';
import { Icon, type IconName } from '../ui/Icon';
import { onReading, readAloud, readingNow, useNoteOnScreen, type ReadMark } from '../ui/ReadAloud';
import { T } from '../ui/Text';
import { color } from '../ui/theme';
import { openWebSearch } from '../ui/WebSearch';

type Params = {
  /** A PDF kept with a note (its attachment id) */
  id?: string;
  /** Or any PDF file in the app's storage (Scan to PDF), with its name */
  uri?: string;
  name?: string;
  /** Opens Find with these words */
  q?: string;
  /** What Back goes to */
  from?: string;
  /** Opens at this page (a quote's source line) */
  page?: string;
};

/** The stack navigator's part this screen uses to save before it closes. */
type Leaving = {
  addListener: (
    type: 'beforeRemove',
    listener: (e: { preventDefault: () => void; data: { action: object } }) => void
  ) => () => void;
  dispatch: (action: object) => void;
};

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** Where reading started inside the first page sent to be read (reading from a selection). */
const readOffsets = new Map<string, number>();

/**
 * A PDF in Celestial (PDF.js in a web view): pages to scroll and pinch, highlights in five colours
 * with notes (saved inside the PDF a moment after each change), Find, the page list, Read aloud
 * from a page or a selection, and Share / Save to phone / Open in another app.
 */
export default function PdfViewer() {
  const params = useLocalSearchParams<Params>();
  const insets = useSafeAreaInsets();
  const navigation = useNavigation() as unknown as Leaving;
  const showToast = useUi((u) => u.showToast);
  const attId = params.id ?? null;
  const readKey = `pdf:${attId ?? params.uri ?? ''}`;
  const from = params.from || 'Back';

  const [att, setAtt] = useState<Attachment | null>(null);
  const [phase, setPhase] = useState<'opening' | 'ready' | 'failed'>('opening');
  const [problem, setProblem] = useState('');
  const [at, setAt] = useState({ page: 1, pages: 0 });
  const [finding, setFinding] = useState<string | null>(params.q ? params.q : null);
  const [found, setFound] = useState({ index: 0, count: 0 });
  const [gridOpen, setGridOpen] = useState(false);
  const [menu, setMenu] = useState(false);
  const [hlNote, setHlNote] = useState<HighlightNote | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  /** The file is there (for "Open in another app" when the viewer can't show it). */
  const [hasFile, setHasFile] = useState(false);

  const web = useRef<{ injectJavaScript: (js: string) => void } | null>(null);
  const live = useRef({
    file: null as File | null,
    pageReady: false,
    sent: false,
    dirty: false,
    leaving: false,
    saveSeq: 0,
    waiters: new Map<number, () => void>(),
    writing: Promise.resolve() as Promise<unknown>,
  });
  const incoming = useRef(new Pieces());
  // Saved PDFs waiting for their "saved" message (by save id).
  const savedPieces = useRef(new Map<number, string[]>());
  // A new page after the phone closed the old one to free memory.
  const [webKey, setWebKey] = useState(0);

  const name = att?.name ?? params.name ?? 'PDF';
  const title = name.replace(/\.pdf$/i, '');

  const send = (c: PdfCommand) => web.current?.injectJavaScript(`window.celPdf(${JSON.stringify(c)});true;`);

  useNoteOnScreen(readKey, from);

  // ── Opening ────────────────────────────────────────────────────────────────

  const sendFile = async () => {
    const L = live.current;
    if (!L.file || !L.pageReady || L.sent) return;
    L.sent = true;
    try {
      const pieces = await pdfPieces(L.file);
      pieces.forEach((b64, i) => send({ cmd: 'part', i, n: pieces.length, b64 }));
    } catch (e) {
      logProblem('Opening a PDF', e);
      setProblem(`Couldn’t read the file: ${why(e)}`);
      setPhase('failed');
    }
  };

  useEffect(() => {
    let alive = true;
    (async () => {
      if (attId) {
        // A fresh scan gets its read words first, so they can be selected.
        await openingPdf(attId);
        const a = await getAttachment(await notesDb(), attId);
        if (!a) throw new Error('This PDF isn’t on this phone (it may have come from another phone’s note).');
        if (!alive) return;
        setAtt(a);
        live.current.file = fileOf(a);
      } else if (params.uri) live.current.file = new File(params.uri);
      const f = live.current.file;
      if (!f || !f.exists) throw new Error('This PDF isn’t on this phone any more.');
      setHasFile(true);
      await sendFile();
    })().catch((e) => {
      if (!alive) return;
      setProblem(why(e));
      setPhase('failed');
    });
    return () => {
      alive = false;
      if (attId) closedPdf(attId);
    };
    // Opened once per PDF; sendFile reads refs.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attId, params.uri]);

  // ── Saving highlights ──────────────────────────────────────────────────────

  const saved = async (summary: PdfSummary, pieces: string[]) => {
    const L = live.current;
    if (!L.file) return;
    const size = await writeOver(L.file, pieces);
    L.dirty = false;
    if (attId) {
      await changeNotes((db) => updateAttachment(db, attId, { size, pages: summary.pages, marks: summary.highlights }));
    }
  };

  /** Saves now if anything changed; resolves once the file is written (or nothing needed saving). */
  const flush = (): Promise<void> => {
    const L = live.current;
    if (!L.sent) return L.writing.then(() => {});
    const id = ++L.saveSeq;
    return new Promise<void>((resolve) => {
      const t = setTimeout(() => {
        L.waiters.delete(id);
        resolve();
      }, 15_000);
      L.waiters.set(id, () => {
        clearTimeout(t);
        L.writing.then(() => resolve(), () => resolve());
      });
      send({ cmd: 'save', id });
    });
  };

  const answered = (id: number) => {
    const w = live.current.waiters.get(id);
    live.current.waiters.delete(id);
    w?.();
  };

  // Leaving saves first (Back, the back gesture, or the reading bar opening a note).
  useEffect(() => {
    const sub = navigation.addListener('beforeRemove', (e) => {
      const L = live.current;
      if (L.leaving || !L.sent) return;
      e.preventDefault();
      L.leaving = true;
      if (L.dirty) setBusy('Saving highlights…');
      flush().finally(() => navigation.dispatch(e.data.action));
    });
    return sub;
    // flush reads refs; one listener for the screen's life.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation]);

  // Going to the background saves too.
  useEffect(() => {
    const sub = AppState.addEventListener('change', (st) => {
      if (st !== 'active' && live.current.dirty && !live.current.leaving) void flush();
    });
    return () => sub.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const closeFind = () => {
    setFinding(null);
    setFound({ index: 0, count: 0 });
    send({ cmd: 'findEnd' });
  };

  // Back closes the page list or Find first.
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (gridOpen) {
        send({ cmd: 'grid', open: false });
        return true;
      }
      if (finding !== null) {
        closeFind();
        return true;
      }
      return false;
    });
    return () => sub.remove();
  });

  // ── Read aloud ─────────────────────────────────────────────────────────────

  const markFor = (start: number, mark: ReadMark) => {
    const offset = mark.block === 0 ? (readOffsets.get(readKey) ?? 0) : 0;
    send({ cmd: 'readMark', page: start + mark.block, start: offset + mark.sentence[0], end: offset + mark.sentence[1] });
  };

  useEffect(
    () =>
      onReading((e) => {
        if (e.noteId !== readKey) return;
        if (e.kind === 'mark') markFor(e.start, e.mark);
        else if (e.kind === 'follow') send({ cmd: 'readFollow' });
        else send({ cmd: 'readEnd' });
      }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [readKey]
  );

  // ── Messages from the page ─────────────────────────────────────────────────

  const onMessage = (e: WebViewMessageEvent) => {
    let m: PdfMessage;
    try {
      m = JSON.parse(e.nativeEvent.data) as PdfMessage;
    } catch {
      return;
    }
    const L = live.current;
    switch (m.type) {
      case 'pdf-ready':
        // Also after the page was started again (the phone closed it to free memory).
        L.pageReady = true;
        L.sent = false;
        void sendFile();
        return;
      case 'pdf-loaded': {
        setPhase('ready');
        // A PDF kept with a note: its highlights can go into the note as quotes.
        send({ cmd: 'canQuote', on: !!attId });
        if (params.page && Number(params.page) > 1) send({ cmd: 'goto', page: Number(params.page) });
        if (finding) send({ cmd: 'find', q: finding });
        const now = readingNow();
        if (now?.noteId === readKey && now.mark) markFor(now.start, now.mark);
        return;
      }
      case 'pdf-error':
        if (phase === 'ready') {
          logProblem('In the PDF viewer', new Error(m.message));
          return;
        }
        setProblem(m.message);
        setPhase('failed');
        return;
      case 'pdf-page':
        setAt({ page: m.page, pages: m.pages });
        return;
      case 'pdf-quote':
        if (!m.items.length) showToast('No words found under this highlight', undefined, 'alert-circle-outline');
        else addQuotes(m.items);
        return;
      case 'pdf-grid':
        setGridOpen(m.open);
        return;
      case 'pdf-find':
        setFound({ index: m.index, count: m.count });
        return;
      case 'pdf-changed':
        L.dirty = true;
        return;
      case 'pdf-save-part':
        if (incoming.current.add(m.i, m.n, m.b64)) savedPieces.current.set(m.id, incoming.current.take());
        return;
      case 'pdf-saved': {
        const pieces = savedPieces.current.get(m.id) ?? [];
        savedPieces.current.delete(m.id);
        const id = m.id;
        L.writing = L.writing
          .then(() => saved(m.summary, pieces))
          .catch((err) => {
            logProblem('Saving highlights in a PDF', err);
            showToast(`Couldn’t save the highlights: ${why(err)}`, undefined, 'alert-circle-outline');
          });
        if (id) void L.writing.then(() => answered(id));
        return;
      }
      case 'pdf-unchanged':
        answered(m.id);
        return;
      case 'pdf-save-failed':
        logProblem('Saving highlights in a PDF', new Error(m.message));
        showToast(`Couldn’t save the highlights: ${m.message}`, undefined, 'alert-circle-outline');
        answered(m.id);
        return;
      case 'pdf-hl-note':
        setHlNote({ id: m.key, text: m.quote, note: m.note, color: m.color, editable: true });
        return;
      case 'pdf-lookup':
        // Add to note in the Look up sheet puts the words under this PDF's card, like its highlights.
        openWebSearch(m.text, att ? { noteId: att.noteId, anchor: att.id } : null);
        return;
      case 'pdf-share':
        Share.share({ message: `“${m.text}”\n— ${name}, page ${m.page}` }).catch(() => {});
        return;
      case 'pdf-copy':
        setStringAsync(m.text).catch((err) => logProblem('Copying from a PDF', err));
        if (!(Platform.OS === 'android' && Number(Platform.Version) >= 33)) showToast('Copied', undefined, 'content-copy');
        return;
      case 'pdf-link':
        if (/^(https?:|mailto:|tel:)/i.test(m.url)) Linking.openURL(m.url).catch(() => {});
        return;
      case 'pdf-read': {
        readOffsets.set(readKey, m.start);
        const blocks = [m.blocks[0].slice(m.start), ...m.blocks.slice(1)];
        readAloud({ noteId: readKey, title, start: m.page, blocks });
        return;
      }
      case 'pdf-read-none':
        showToast(
          att?.readState === 'waiting'
            ? 'This scan’s words are still being read. Try again in a minute.'
            : 'There are no words to read here.',
          undefined,
          'volume-off'
        );
        return;
    }
  };
  // ── Find ───────────────────────────────────────────────────────────────────

  useEffect(() => {
    if (finding === null || phase !== 'ready') return;
    const t = setTimeout(() => send({ cmd: 'find', q: finding }), 250);
    return () => clearTimeout(t);
  }, [finding, phase]);

  // ── The ⋯ menu ─────────────────────────────────────────────────────────────

  const fileForOthers = async (): Promise<File | null> => {
    if (live.current.dirty) setBusy('Saving highlights…');
    try {
      await flush();
    } finally {
      setBusy(null);
    }
    return live.current.file;
  };

  /** Highlighted words into the PDF's note: quotes under its card (now, or when the note opens). */
  const addQuotes = (items: { text: string; page: number; note: string }[]) => {
    if (!att) return;
    deliverToNote(att.noteId, {
      cmd: 'quotes',
      of: att.id,
      items: items.map((q) => ({ text: q.text, note: q.note, source: `${att.name}, page ${q.page}`, src: `pdf:${att.id}:${q.page}` })),
    });
    showToast(items.length === 1 ? 'Added to the note' : `${items.length} quotes added to the note`, undefined, 'note-plus-outline');
  };

  const act = async (key: string) => {
    setMenu(false);
    tick();
    try {
      if (key === 'quotes') {
        // Every highlight, in page order (saved first, so the list is current).
        if (live.current.dirty) setBusy('Saving highlights…');
        try {
          await flush();
        } finally {
          setBusy(null);
        }
        const a = attId ? await getAttachment(await notesDb(), attId) : null;
        const hs = (a?.marks ?? []).filter((h) => h.text.trim());
        if (!hs.length) showToast('No highlights with words in this PDF yet', undefined, 'alert-circle-outline');
        else addQuotes(hs.map((h) => ({ text: h.text, page: h.page, note: h.note })));
      } else if (key === 'read') send({ cmd: 'read', from: 'page' });
      else if (key === 'pages') send({ cmd: 'grid', open: true });
      else if (key === 'find') setFinding((f) => f ?? '');
      else if (key === 'share') {
        const f = await fileForOthers();
        if (att) await shareAttachment(att);
        else if (f) {
          const named = new File(f.parentDirectory, `${safeFileName(title, 'PDF')}.pdf`);
          if (named.uri !== f.uri) {
            if (named.exists) named.delete();
            f.copySync(named);
          }
          await Sharing.shareAsync(named.uri, { mimeType: 'application/pdf', dialogTitle: title });
        }
      } else if (key === 'open') {
        const f = await fileForOthers();
        if (att) await openInPhoneApp(att);
        else await f?.preview({ mimeType: 'application/pdf' });
      } else if (key === 'save') {
        const f = await fileForOthers();
        if (!f) return;
        const where = await saveToPhone(f, att ? outName(att) : `${safeFileName(title, 'PDF')}.pdf`, 'application/pdf');
        showToast(`Saved in ${where}`, undefined, 'check');
      }
    } catch (e) {
      if (isCancel(e)) return;
      logProblem('In the PDF viewer', e);
      showToast(why(e), undefined, 'alert-circle-outline');
    }
  };

  const actions: { key: string; label: string; icon: IconName }[] = [
    { key: 'read', label: 'Read aloud from this page', icon: 'volume-high' },
    { key: 'find', label: 'Find words', icon: 'magnify' },
    { key: 'pages', label: 'Pages', icon: 'view-grid-outline' },
    ...(attId && att?.marks?.length ? [{ key: 'quotes', label: 'Add all highlights to note', icon: 'note-plus-outline' as IconName }] : []),
    { key: 'share', label: 'Share', icon: 'share-variant-outline' },
    { key: 'save', label: 'Save to phone', icon: 'folder-download-outline' },
    { key: 'open', label: 'Open in another app', icon: 'open-in-new' },
  ];

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      {finding !== null ? (
        <View style={s.findWrap}>
          <FindBar
            query={finding}
            found={found}
            autoFocus={!params.q}
            placeholder="Find in PDF"
            onChange={setFinding}
            onStep={(dir) => finding.trim() && send({ cmd: 'find', q: finding, again: true, back: dir < 0 })}
            onClose={closeFind}
          />
        </View>
      ) : (
        <View style={s.header}>
          <Pressable
            onPress={() => router.back()}
            style={s.back}
            hitSlop={6}
            accessibilityRole="button"
            accessibilityLabel={`Back to ${from}`}>
            <Icon name="chevron-left" size={30} c={color.ink} />
          </Pressable>
          <T v="headline" numberOfLines={1} style={s.title}>
            {title}
          </T>
          {phase === 'ready' && at.pages ? (
            <Pressable
              onPress={() => send({ cmd: 'grid', open: !gridOpen })}
              style={[s.pageChip, gridOpen && s.pageChipOn]}
              hitSlop={6}
              accessibilityRole="button"
              accessibilityLabel={`Page ${at.page} of ${at.pages}. Show all pages`}>
              <T v="footMedium" tabular>
                {at.page}/{at.pages}
              </T>
            </Pressable>
          ) : null}
          <Pressable
            onPress={() => setFinding('')}
            disabled={phase !== 'ready'}
            style={s.iconBtn}
            accessibilityRole="button"
            accessibilityLabel="Find words in this PDF">
            <Icon name="magnify" size={24} c={phase === 'ready' ? color.ink : color.ink3} />
          </Pressable>
          <Pressable
            onPress={() => setMenu(true)}
            disabled={phase === 'opening'}
            style={s.iconBtn}
            accessibilityRole="button"
            accessibilityLabel="More">
            <Icon name="dots-horizontal" size={24} c={phase === 'opening' ? color.ink3 : color.ink} />
          </Pressable>
        </View>
      )}
      <View style={s.body}>
        <WebView
          key={webKey}
          ref={(w) => {
            web.current = w;
          }}
          source={{ html: pdfViewerHtml, baseUrl: 'https://celestial.local/' }}
          originWhitelist={['*']}
          onMessage={onMessage}
          menuItems={Platform.OS === 'android' ? QUIET_MENU : undefined}
          onShouldStartLoadWithRequest={(r) => r.url.startsWith('https://celestial.local') || r.url.startsWith('about:')}
          onRenderProcessGone={() => {
            // The phone closed the page to free memory: a new one asks for the PDF again.
            live.current.pageReady = false;
            live.current.sent = false;
            setWebKey((k) => k + 1);
          }}
          setSupportMultipleWindows={false}
          textZoom={100}
          overScrollMode="never"
          javaScriptEnabled
          style={s.web}
          containerStyle={s.web}
        />
        {phase !== 'ready' ? (
          <View style={s.cover}>
            {phase === 'opening' ? (
              <>
                <ActivityIndicator color={color.ink2} />
                <T v="sub" c={color.ink2}>
                  Opening…
                </T>
              </>
            ) : (
              <>
                <Icon name="file-alert-outline" size={36} c={color.ink3} />
                <T v="body" c={color.ink2} style={s.center}>
                  {problem || 'Couldn’t open this PDF.'}
                </T>
                {hasFile ? (
                  <Pressable onPress={() => void act('open')} style={s.openOther} accessibilityRole="button">
                    <T v="headline">Open in another app</T>
                  </Pressable>
                ) : null}
              </>
            )}
          </View>
        ) : null}
      </View>
      {busy ? (
        <View style={[s.busy, { top: insets.top + 64 }]} pointerEvents="none">
          <ActivityIndicator size="small" color={color.ink} />
          <T v="subMedium">{busy}</T>
        </View>
      ) : null}
      <Sheet visible={menu} onClose={() => setMenu(false)}>
        <View style={s.sheetHead}>
          <T v="headline" numberOfLines={2}>
            {name}
          </T>
          {att?.marks?.length ? (
            <T v="foot" c={color.ink2}>
              {att.marks.length === 1 ? '1 highlight' : `${att.marks.length} highlights`}
            </T>
          ) : null}
        </View>
        {actions.map((x) => (
          <Pressable
            key={x.key}
            onPress={() => void act(x.key)}
            disabled={phase !== 'ready' && x.key !== 'open' && x.key !== 'share' && x.key !== 'save'}
            style={({ pressed }) => [s.row, pressed && s.pressed]}
            accessibilityRole="button">
            <Icon name={x.icon} size={22} c={color.ink} />
            <T v="body">{x.label}</T>
          </Pressable>
        ))}
      </Sheet>
      <HighlightNoteSheet
        note={hlNote}
        onSave={(key, text) => {
          send({ cmd: 'note', key, text });
          setHlNote(null);
        }}
        onClose={() => {
          send({ cmd: 'noteClosed' });
          setHlNote(null);
        }}
      />
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  header: { height: 56, flexDirection: 'row', alignItems: 'center', paddingLeft: 2, paddingRight: 4, gap: 2 },
  findWrap: { paddingTop: 8 },
  back: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, minWidth: 0, marginLeft: 2 },
  pageChip: {
    height: 30,
    minWidth: 44,
    paddingHorizontal: 10,
    borderRadius: 15,
    backgroundColor: color.fill,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 6,
  },
  pageChipOn: { backgroundColor: color.yellow },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  body: { flex: 1, backgroundColor: '#EDEDF2' },
  web: { flex: 1, backgroundColor: '#EDEDF2' },
  cover: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
    gap: 12,
    padding: 32,
    backgroundColor: '#EDEDF2',
  },
  center: { textAlign: 'center' },
  openOther: { height: 44, paddingHorizontal: 18, borderRadius: 22, backgroundColor: color.yellow, justifyContent: 'center' },
  busy: {
    position: 'absolute',
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 16,
    height: 40,
    borderRadius: 20,
    backgroundColor: color.white,
    elevation: 4,
  },
  sheetHead: { paddingHorizontal: 20, paddingBottom: 8, gap: 2 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 52, paddingHorizontal: 20 },
  pressed: { opacity: 0.6 },
});
