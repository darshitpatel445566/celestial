import { getStringAsync, setStringAsync } from 'expo-clipboard';
import { useRef, useState, type RefObject } from 'react';
import { Pressable, Share, StyleSheet } from 'react-native';
import type { WebView, WebViewMessageEvent } from 'react-native-webview';

import { tick } from '../../lib/haptics';
import { logProblem } from '../../lib/problems';
import { useUi } from '../../lib/store';
import { Sheet } from '../../ui/controls';
import { Icon } from '../../ui/Icon';
import { T } from '../../ui/Text';
import { color, SIDE } from '../../ui/theme';
import { openWebSearch } from '../../ui/WebSearch';
import type { HighlightNote } from '../editor/protocol';
import { HighlightNoteSheet } from '../HighlightNoteSheet';
import { hostOf } from '../linkMeta';
import { uuid } from '../model';
import { deliverToNote } from '../noteInbox';
import {
  createNote,
  INBOX_ID,
  listWebHighlights,
  pageKey,
  putWebHighlight,
  recentNotes,
  removeWebHighlight,
  setWebHighlightColor,
  setWebHighlightNote,
  type NoteItem,
  type WebHighlight,
} from '../sql';
import { changeNotes, notesDb } from '../store';
import { webSource } from './openBrowser';

/** Where Add to note puts quotes: a note, and where in it (see the `quotes` command). */
export type NoteTarget = { noteId: string; anchor: string | null; title?: string };

/** What the page says to the app (pageScript.ts). */
type PageMessage =
  | { type: 'web-page'; url: string; title: string }
  | { type: 'web-new'; id: string; quote: string; prefix: string; suffix: string; color: string; then: 'none' | 'quote' | 'note' }
  | { type: 'web-color'; id: string; color: string }
  | { type: 'web-remove'; id: string }
  | { type: 'web-quote' | 'web-note'; id: string }
  | { type: 'web-copy' | 'web-lookup' | 'web-share'; text: string }
  | { type: 'web-paste' }
  | { type: 'web-missing'; ids: string[] };

const esc = (t: string) => t.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** A highlight just made on the page, kept for that page. */
function newHighlight(m: { id: string; quote: string; prefix: string; suffix: string; color: string }, url: string, title: string): WebHighlight {
  return { id: m.id, url: pageKey(url), title, quote: m.quote, prefix: m.prefix, suffix: m.suffix, color: m.color, note: '', createdAt: Date.now() };
}

/** "Paddy prices rise · agrowon.com" (just the site when the page has no title of its own). */
export function sourceOf(h: WebHighlight): string {
  const site = hostOf(h.url);
  const title = h.title.trim();
  return title && title.toLowerCase() !== site.toLowerCase() ? `${title} · ${site}` : site;
}

/**
 * A web page with our menus (pageScript.ts), in Celestial's browser or the Look up sheet: the
 * page's highlights (kept for it, with their notes), Add to note (into the note the page was opened
 * for, else one picked here), Copy, Look up, Share and the page's own text boxes' Paste. The same
 * in both places.
 */
export function useWebPage(o: { web: RefObject<WebView<object> | null>; target?: NoteTarget | null; hl?: string | null; url?: string }) {
  const showToast = useUi((u) => u.showToast);
  const [page, setPage] = useState({ url: o.url ?? '', title: '' });
  const [marks, setMarks] = useState<WebHighlight[]>([]);
  const [missing, setMissing] = useState<string[]>([]);
  // Add to note with no note to go to yet: which one?
  const [picking, setPicking] = useState<WebHighlight | null>(null);
  const [recent, setRecent] = useState<NoteItem[]>([]);
  const [hlNote, setHlNote] = useState<HighlightNote | null>(null);
  const live = useRef({ url: o.url ?? '', title: '', key: '' });
  const target = useRef<NoteTarget | null>(o.target ?? null);
  const scrollToHl = useRef(o.hl ?? null);

  const send = (c: object) => o.web.current?.injectJavaScript(`window.celWeb&&window.celWeb(${JSON.stringify(c)});true;`);

  const loadMarks = async (url: string) => {
    try {
      const list = await listWebHighlights(await notesDb(), url);
      setMarks(list);
      setMissing([]);
      send({
        cmd: 'marks',
        items: list.map((h) => ({ id: h.id, quote: h.quote, prefix: h.prefix, suffix: h.suffix, color: h.color, note: !!h.note })),
      });
      const want = scrollToHl.current;
      if (want && list.some((h) => h.id === want)) {
        scrollToHl.current = null;
        setTimeout(() => send({ cmd: 'scrollTo', id: want }), 900);
      }
    } catch (e) {
      logProblem('Showing a page’s highlights', e);
    }
  };

  const deliver = (t: NoteTarget, h: WebHighlight) => {
    deliverToNote(t.noteId, {
      cmd: 'quotes',
      of: t.anchor,
      items: [{ text: h.quote, source: sourceOf(h), src: webSource(h.id, h.url), note: h.note || undefined }],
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
    // A new note in Inbox, named after the page, with this quote (and its note) in it.
    const id = uuid();
    const title = (live.current.title || hostOf(h.url)).slice(0, 120);
    const src = webSource(h.id, h.url);
    const source = sourceOf(h);
    const html = `<blockquote><p>${esc(h.quote)}</p><p data-qsrc="${esc(src)}">— ${esc(source)}</p></blockquote><p>${esc(h.note)}</p>`;
    try {
      await changeNotes((db) =>
        createNote(db, {
          id,
          folderId: INBOX_ID,
          font: 'sans',
          title,
          html,
          text: `${h.quote}\n— ${source}${h.note ? `\n${h.note}` : ''}`,
          checks: 0,
          checked: 0,
        })
      );
      target.current = { noteId: id, anchor: null, title };
      showToast(`Added to a new note: “${title}”`, undefined, 'note-plus-outline');
    } catch (e) {
      logProblem('Making a note from a web page', e);
      showToast('Couldn’t make the note', undefined, 'alert-circle-outline');
    }
  };

  const openNote = (h: WebHighlight) => setHlNote({ id: h.id, text: h.quote, note: h.note, color: h.color, editable: true });

  const saveNote = (id: string, text: string) => {
    const note = text.trim();
    setHlNote(null);
    setMarks((list) => list.map((h) => (h.id === id ? { ...h, note } : h)));
    send({ cmd: 'note', id, has: !!note });
    void changeNotes((db) => setWebHighlightNote(db, id, note)).catch((e) => logProblem('Keeping a web highlight’s note', e));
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
        setPage({ url: m.url, title: m.title });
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
        else if (m.then === 'note') openNote(h);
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
      case 'web-quote':
      case 'web-note': {
        const h = marks.find((x) => x.id === m.id);
        if (!h) return;
        if (m.type === 'web-quote') addQuote(h);
        else openNote(h);
        return;
      }
      case 'web-copy':
        setStringAsync(m.text)
          .then(() => showToast('Copied', undefined, 'content-copy'))
          .catch((err) => logProblem('Copying from a web page', err));
        return;
      case 'web-lookup':
        // Quotes from the Look up sheet go where this page's go.
        openWebSearch(m.text, target.current);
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

  const sheets = (
    <>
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
      <HighlightNoteSheet note={hlNote} onSave={saveNote} onClose={() => setHlNote(null)} />
    </>
  );

  return { page, live, marks, missing, onMessage, send, addQuote, sheets, target };
}

const s = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center', gap: 16, minHeight: 52, paddingHorizontal: SIDE },
  pressed: { backgroundColor: color.fill },
  flex: { flex: 1 },
});
