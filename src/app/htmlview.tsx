import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { Problem, shareAttachment } from '../notes/attach';
import { fileOf } from '../notes/files';
import { getAttachment, getNote, listAttachments, recoverNotes, trashNotes, type Attachment } from '../notes/sql';
import { changeNotes, notesDb } from '../notes/store';
import { openBrowser } from '../notes/web/openBrowser';
import { Icon } from '../ui/Icon';
import { T } from '../ui/Text';
import { color, SIDE } from '../ui/theme';

/** `id`: the .html file; `note`: its note (a page from Claude), which can then be deleted from here. */
type Params = { id?: string; note?: string; from?: string };
type Loaded = { a: Attachment; html: string; title: string; noteId: string; deleted: boolean };

// Pages open on this made-up address so their own storage works (a quiz remembering answers);
// nothing is fetched from it, and links out of the page open in Celestial's browser.
const BASE = 'https://page.celestial.invalid/';

/** A web page kept in a note (pages Claude pushes), shown as the page itself. */
export default function HtmlView() {
  const { id, note, from } = useLocalSearchParams<Params>();
  const insets = useSafeAreaInsets();
  const showToast = useUi((s) => s.showToast);
  const [page, setPage] = useState<Loaded | null>(null);
  const [problem, setProblem] = useState('');

  useEffect(() => {
    let live = true;
    (async () => {
      const db = await notesDb();
      const byId = id ? await getAttachment(db, id) : null;
      const a = byId ?? (note ? ((await listAttachments(db, note)).find((x) => /^html?$/i.test(x.ext)) ?? null) : null);
      if (!a && note) {
        // A note of your own (in the Claude folder, say): it opens as a note.
        if (live) router.replace({ pathname: '/note', params: { id: note, from: from ?? 'Claude' } });
        return;
      }
      if (!a) throw new Problem('This page isn’t on this phone any more.');
      const f = fileOf(a);
      if (!f.exists) throw new Problem('This page’s file isn’t on this phone any more.');
      const n = await getNote(db, a.noteId);
      const html = await f.text();
      if (live) setPage({ a, html, title: n?.title || a.name.replace(/\.html?$/i, ''), noteId: a.noteId, deleted: n?.deletedAt != null });
    })().catch((e: unknown) => {
      if (!(e instanceof Problem)) logProblem('Opening a page', e);
      if (live) setProblem(e instanceof Error ? e.message : String(e));
    });
    return () => {
      live = false;
    };
  }, [id, note, from]);

  const share = () => {
    if (page) shareAttachment(page.a).catch((e: unknown) => showToast(e instanceof Error ? e.message : 'Couldn’t share it.', undefined, 'alert-circle-outline'));
  };

  const remove = () => {
    if (!page) return;
    const { noteId, title } = page;
    changeNotes((db) => trashNotes(db, [noteId]))
      .then(() => {
        showToast(
          `“${title}” deleted`,
          () => {
            changeNotes((db) => recoverNotes(db, [noteId])).catch((e: unknown) => logProblem('Undoing a delete', e));
          },
          'delete-outline'
        );
        router.back();
      })
      .catch((e: unknown) => {
        logProblem('Deleting a page', e);
        showToast('Couldn’t delete it.', undefined, 'alert-circle-outline');
      });
  };

  return (
    <View style={[s.root, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <Pressable onPress={() => router.back()} style={s.iconBtn} hitSlop={6} accessibilityRole="button" accessibilityLabel={`Back to ${from || 'Claude'}`}>
          <Icon name="chevron-left" size={30} c={color.ink} />
        </Pressable>
        <T v="subMedium" numberOfLines={1} style={s.title}>
          {page?.title ?? ''}
        </T>
        {page ? (
          <Pressable onPress={share} style={s.iconBtn} accessibilityRole="button" accessibilityLabel="Share the page">
            <Icon name="share-variant-outline" size={22} c={color.ink} />
          </Pressable>
        ) : null}
        {page && note && !page.deleted ? (
          <Pressable onPress={remove} style={s.iconBtn} accessibilityRole="button" accessibilityLabel="Delete the page">
            <Icon name="delete-outline" size={23} c={color.ink} />
          </Pressable>
        ) : null}
      </View>
      {page ? (
        <WebView
          source={{ html: page.html, baseUrl: BASE }}
          originWhitelist={['*']}
          setSupportMultipleWindows={false}
          style={s.web}
          onShouldStartLoadWithRequest={(r) => {
            const url = r.url;
            // The page itself, and jumps within it.
            if (url === BASE || url.startsWith(`${BASE}#`) || /^(about|data|blob):/i.test(url)) return true;
            // A page's own frames (a video, a map) load in place.
            if (r.isTopFrame === false) return true;
            if (/^https?:\/\//i.test(url) && !url.startsWith(BASE)) {
              openBrowser({ url, from: page.title });
              return false;
            }
            if (/^(mailto|tel|sms|geo|intent|whatsapp|upi):/i.test(url)) Linking.openURL(url).catch(() => undefined);
            return false;
          }}
        />
      ) : (
        <View style={s.center}>
          <T v="sub" c={color.ink2}>
            {problem}
          </T>
        </View>
      )}
    </View>
  );
}

const s = StyleSheet.create({
  root: { flex: 1, backgroundColor: color.bg },
  header: { height: 52, flexDirection: 'row', alignItems: 'center', paddingLeft: 2, paddingRight: 6, gap: 2 },
  iconBtn: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  title: { flex: 1, marginHorizontal: 4 },
  web: { flex: 1 },
  center: { flex: 1, paddingHorizontal: SIDE, paddingTop: 40 },
});
