import { getStringAsync, setStringAsync, StringFormat } from 'expo-clipboard';
import { router } from 'expo-router';
import { Linking, Platform } from 'react-native';

import { tick } from '../../lib/haptics';
import { logProblem } from '../../lib/problems';
import { useStore, useUi } from '../../lib/store';
import { openAskAi } from '../../ui/AskAi';
import { readAloud } from '../../ui/ReadAloud';
import { openWebSearch } from '../../ui/WebSearch';
import { openLinkBoxSheet } from '../LinkBoxSheet';
import { itemCards, taskCards } from '../cards';
import { noteCards, noteLinkInfo } from '../sql';
import { notesDb } from '../store';
import { boxPreview, previewFor } from '../linkPreview';
import { openBrowser, parseWebSource } from '../web/openBrowser';
import type { CelInstance } from './bridge';
import type { CelMessage } from './protocol';

/** Android 13 and newer show their own note when something is copied. */
const phoneSaysCopied = Platform.OS === 'android' && Number(Platform.Version) >= 33;

/** Real HTML has tags; the phone turns plain text into "HTML" by escaping it, which has none. */
const hasTags = (html: string) => /<[a-z!/][^>]*>/i.test(html);

async function paste(editor: CelInstance, plain: boolean) {
  const showToast = useUi.getState().showToast;
  try {
    const html = plain ? '' : await getStringAsync({ preferredFormat: StringFormat.HTML });
    const text = await getStringAsync();
    if (!text && !hasTags(html)) {
      showToast('Nothing to paste', undefined, 'clipboard-outline');
      return;
    }
    if (plain) editor.cel({ cmd: 'insertText', text });
    else editor.cel({ cmd: 'paste', text, ...(hasTags(html) ? { html } : {}) });
  } catch (e) {
    logProblem('Reading the clipboard', e);
  }
}

/**
 * What both editors (a note's page and the quick card) do the same way: links, haptics, the menu's
 * Cut, Copy and Paste, the search sheet, Read aloud and Ask AI. True when the message was handled.
 */
export function handleSharedMessage(m: CelMessage, editor: CelInstance, from?: { noteId: string; label?: string }): boolean {
  const showToast = useUi.getState().showToast;
  switch (m.type) {
    case 'cel-open':
      // Web pages open in Celestial's browser (quotes from them come back under this link).
      if (/^https?:/i.test(m.payload))
        openBrowser({ url: m.payload, from: from?.label ?? 'Note', noteId: from?.noteId, anchor: from ? `link:${m.payload}` : null });
      else if (/^(mailto:|tel:)/i.test(m.payload)) Linking.openURL(m.payload).catch(() => {});
      return true;
    case 'cel-lb-need': {
      const url = m.payload;
      void previewFor(url)
        .then(boxPreview)
        .then((preview) => editor.cel({ cmd: 'lbData', url, preview }));
      return true;
    }
    case 'cel-nl-need': {
      // Link chips: their notes' names now, their parts' names, and whether they still exist.
      const ids = m.payload;
      void notesDb()
        .then((db) => noteLinkInfo(db, ids))
        .then((items) => editor.cel({ cmd: 'nlData', items }))
        .catch((e) => logProblem('Reading linked notes', e));
      return true;
    }
    case 'cel-card-need': {
      // Cards: what their notes (name, colour, open tasks) and alarms (time, when) are now.
      const { notes, items, tasks } = m.payload;
      void notesDb()
        .then((db) => noteCards(db, notes))
        .then((n) => {
          const st = useStore.getState();
          editor.cel({ cmd: 'cardData', notes: n, items: itemCards(items, st.items), tasks: taskCards(tasks, st.tasks, st.items) });
        })
        .catch((e) => logProblem('Reading what cards show', e));
      return true;
    }
    case 'cel-lb-open':
      openBrowser({ url: m.payload, from: from?.label ?? 'Note', noteId: from?.noteId, anchor: from ? `lb:${m.payload}` : null });
      return true;
    case 'cel-lb-more':
      openLinkBoxSheet({ url: m.payload.url, pos: m.payload.pos, send: (c) => editor.cel(c) });
      return true;
    case 'cel-qsrc': {
      // "pdf:<attachment id>:<page>": the PDF at that page; "web:<highlight>:<address>": the page, at the highlight.
      const web = parseWebSource(m.payload);
      if (web) {
        openBrowser({ url: web.url, from: from?.label ?? 'Note', noteId: from?.noteId, hl: web.id });
        return true;
      }
      const [kind, id, page] = m.payload.split(':');
      if (kind === 'pdf' && id) router.push({ pathname: '/pdfview', params: { id, page: page ?? '1', from: 'Note' } });
      return true;
    }
    case 'cel-haptic':
      tick();
      return true;
    case 'cel-copy': {
      const { text, html, copied, cut } = m.payload;
      if (!copied) {
        const put = html
          ? setStringAsync(html, { inputFormat: StringFormat.HTML })
          : setStringAsync(text);
        put.catch((e) => logProblem('Copying', e));
      }
      if (!phoneSaysCopied) showToast(cut ? 'Cut' : 'Copied', undefined, cut ? 'content-cut' : 'content-copy');
      return true;
    }
    case 'cel-paste':
      void paste(editor, m.payload.plain);
      return true;
    case 'cel-search':
      openWebSearch(m.payload);
      return true;
    case 'cel-read':
      // The quick card (a note screen reads with its own id and highlight).
      readAloud({ noteId: null, ...m.payload });
      return true;
    case 'cel-ask':
      openAskAi(m.payload);
      return true;
    default:
      return false;
  }
}
