/**
 * Share to Celestial / Open with Celestial: PDFs, photos, voice messages and audio, text and links
 * from other apps go into a new note in Inbox, which then opens. The native module
 * (modules/celestial-share) copies the files in; this makes the note.
 */
import { File } from 'expo-file-system';
import { router } from 'expo-router';

import CelestialShare, { type Shared, type SharedFile } from '../../modules/celestial-share';
import { getRingState } from '../lib/engine';
import { logProblem } from '../lib/problems';
import { useUi } from '../lib/store';
import { attachmentHtml } from './attach';
import { addAudio, addFile, addPhoto } from './files';
import { uuid } from './model';
import { textToHtml, titleFor } from './shareText';
import { createNote, INBOX_ID, type Attachment } from './sql';
import { changeNotes } from './store';

const isPdf = (f: SharedFile) => f.mime === 'application/pdf' || /\.pdf$/i.test(f.name);
const isAudio = (f: SharedFile) => f.mime.startsWith('audio/') || f.mime === 'application/ogg';
const isPhoto = (f: SharedFile) => f.mime.startsWith('image/');

async function keep(noteId: string, f: SharedFile): Promise<Attachment> {
  if (isPhoto(f)) {
    return addPhoto(noteId, { uri: f.uri, width: f.width ?? 0, height: f.height ?? 0, fileName: f.name, mimeType: f.mime });
  }
  if (isAudio(f)) return addAudio(noteId, f);
  return addFile(noteId, { uri: f.uri, name: f.name, size: f.size, mimeType: isPdf(f) ? 'application/pdf' : f.mime });
}

async function receive(s: Shared) {
  const showToast = useUi.getState().showToast;
  const id = uuid();
  const atts: Attachment[] = [];
  let failed = s.skipped;
  for (const f of s.files) {
    try {
      atts.push(await keep(id, f));
    } catch (e) {
      failed += 1;
      logProblem('Keeping something shared to Celestial', e);
    } finally {
      // The copy in the cache was only for this.
      try {
        const tmp = new File(f.uri);
        if (tmp.exists) tmp.delete();
      } catch {
        // Cleared with the cache.
      }
    }
  }
  const text = s.text?.trim() ?? '';
  if (!atts.length && !text) {
    showToast('Couldn’t add what was shared (it may be too big, or not a PDF, photo, audio or text).', undefined, 'alert-circle-outline');
    return;
  }
  const title = titleFor(s);
  // A title that is just the text again (a link's page name) isn't repeated in the body.
  const body = text && text !== title ? textToHtml(text) : '';
  const html = `${body}${atts.map(attachmentHtml).join('')}<p></p>`;
  await changeNotes((db) =>
    createNote(db, { id, folderId: INBOX_ID, font: 'sans', title, html, text: body ? text : '', checks: 0, checked: 0 })
  );
  if (failed) showToast(`${failed} item${failed === 1 ? '' : 's'} couldn’t be added (too big or unreadable).`, undefined, 'alert-circle-outline');
  // An alarm ringing keeps its screen; the note waits in Inbox.
  if (getRingState()?.ringing) {
    showToast('Added to a new note in Inbox', undefined, 'tray-arrow-down');
    return;
  }
  router.push({ pathname: '/note', params: { id, from: 'Notes' } });
}

let queue: Promise<void> = Promise.resolve();
const handle = (s: Shared) => {
  queue = queue.then(() => receive(s)).catch((e) => logProblem('Something shared to Celestial', e));
};

/** In the root layout: what Celestial was opened with, and anything shared while it is open. */
export function listenForShares(): () => void {
  if (!CelestialShare) return () => {};
  const sub = CelestialShare.addListener('shared', handle);
  CelestialShare.take()
    .then((s) => s && handle(s))
    .catch((e) => logProblem('Something shared to Celestial', e));
  return () => sub.remove();
}
