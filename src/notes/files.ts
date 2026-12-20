/**
 * Photos, scans, files and voice notes kept with notes: their files live in the app's own storage
 * (`notes-files/<id>.<ext>`, plus a smaller `<id>.view.jpg` for photos shown inside a note), their
 * details in the notes database. Scans, photos and PDFs have their words read on the phone in the
 * background (English, then Hindi), so search finds them: a PDF from elsewhere gives its own words,
 * and only its scanned pages are read from pictures.
 */
import { Directory, File, Paths } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import CelestialOcr, { type OcrResult } from '../../modules/celestial-ocr';
import type { ScanResult } from '../../modules/celestial-scan';
import { logProblem } from '../lib/problems';
import { appStorage } from '../lib/storage';
import { hasDevanagari } from '../lib/roman';
import { uuid } from './model';
import {
  addAttachment,
  attachmentIdsIn,
  listAttachments,
  removeAttachments,
  updateAttachment,
  type Attachment,
  type AttachmentKind,
} from './sql';
import { hindiOnly, joinPages, layoutLines } from './pdf/pageWords';
import { draftNoteIds } from './quick';
import { changeNotes, notesDb } from './store';

/** Photos are shrunk to this many pixels on the long side, unless originals are kept. */
const FULL_PX = 2000;
/** The copy shown inside a note. */
const VIEW_PX = 1200;
export const KEEP_ORIGINALS_KEY = 'notes.keepOriginalPhotos';

const why = (e: unknown) => (e instanceof Error ? e.message : String(e));

function dir(): Directory {
  const d = new Directory(Paths.document, 'notes-files');
  if (!d.exists) d.create({ intermediates: true, idempotent: true });
  return d;
}

export const fileOf = (a: Pick<Attachment, 'id' | 'ext'>) => new File(dir(), `${a.id}.${a.ext}`);
export const viewOf = (id: string) => new File(dir(), `${id}.view.jpg`);
export const pageOf = (id: string, page: number) => new File(dir(), `${id}.p${page}.jpg`);
export const wordsOf = (id: string) => new File(dir(), `${id}.words.json`);
/** A PDF from elsewhere: each page's own words, kept while its scanned pages wait to be read. */
export const ownWordsOf = (id: string) => new File(dir(), `${id}.own.json`);
/** A photo's full-size original, kept only until its words are read (small letters read better). */
export const origOf = (id: string) => new File(dir(), `${id}.orig`);

/** The page pictures an attachment has waiting (looks through the folder: for the rare clean-up). */
function picturesOf(id: string): File[] {
  const name = new RegExp(`^${id}\\.p\\d+\\.jpg$`);
  return dir()
    .list()
    .filter((f): f is File => f instanceof File && name.test(f.name));
}

export const newAttachmentId = () => `a${uuid().replace(/-/g, '').slice(0, 20)}`;

export function keepOriginals(): boolean {
  return appStorage.getItem(KEEP_ORIGINALS_KEY) === '1';
}

const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** "13 Dec 2026, 14:05" */
export function stamp(t = Date.now()): string {
  const d = new Date(t);
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}, ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/** "IMG_2041.HEIC" → "IMG_2041"; picker temp names (long ids) are dropped. */
function baseName(name?: string | null): string {
  if (!name) return '';
  const base = name.split('/').pop()?.replace(/\.[a-z0-9]{1,8}$/i, '') ?? '';
  return /^[0-9a-f-]{24,}$/i.test(base) ? '' : base;
}

const extOf = (name: string, fallback: string) => {
  const m = /\.([a-z0-9]{1,8})$/i.exec(name);
  return (m ? m[1] : fallback).toLowerCase();
};

async function shrink(uri: string, width: number, height: number, px: number, quality: number) {
  const long = Math.max(width, height);
  const ctx = ImageManipulator.manipulate(uri);
  if (long > px) ctx.resize(width >= height ? { width: px } : { height: px });
  const img = await ctx.renderAsync();
  return img.saveAsync({ compress: quality, format: SaveFormat.JPEG });
}

async function save(a: Attachment) {
  await changeNotes((db) => addAttachment(db, a));
}

/** A photo from the camera or gallery, shrunk (unless originals are kept), with a copy to show. */
export async function addPhoto(
  noteId: string,
  picked: { uri: string; width: number; height: number; fileName?: string | null; mimeType?: string | null }
): Promise<Attachment> {
  const id = newAttachmentId();
  const original = keepOriginals();
  const ext = original ? extOf(picked.fileName ?? picked.uri, 'jpg') : 'jpg';
  const target = new File(dir(), `${id}.${ext}`);
  let width = picked.width;
  let height = picked.height;
  if (original) {
    await new File(picked.uri).copy(target);
  } else {
    if (Math.max(picked.width, picked.height) > FULL_PX) {
      try {
        await new File(picked.uri).copy(origOf(id));
      } catch {
        // read from the kept copy instead
      }
    }
    const full = await shrink(picked.uri, picked.width, picked.height, FULL_PX, 0.82);
    await new File(full.uri).move(target);
    width = full.width;
    height = full.height;
  }
  const view = await shrink(target.uri, width, height, VIEW_PX, 0.72);
  await new File(view.uri).move(viewOf(id));
  const a: Attachment = {
    id,
    noteId,
    kind: 'photo',
    name: original && picked.fileName ? picked.fileName : `${baseName(picked.fileName) || `Photo ${stamp()}`}.${ext}`,
    mime: original ? picked.mimeType || 'image/jpeg' : 'image/jpeg',
    ext,
    size: target.size ?? 0,
    width,
    height,
    text: '',
    readState: 'waiting',
    createdAt: Date.now(),
  };
  await save(a);
  readWordsSoon();
  return a;
}

/** A file or PDF picked from the phone or Drive: a copy is kept with the note. */
export async function addFile(
  noteId: string,
  picked: { uri: string; name: string; size?: number | null; mimeType?: string | null }
): Promise<Attachment> {
  const id = newAttachmentId();
  const isPdf = picked.mimeType === 'application/pdf' || /\.pdf$/i.test(picked.name);
  const ext = isPdf ? 'pdf' : extOf(picked.name, 'bin');
  const target = new File(dir(), `${id}.${ext}`);
  await new File(picked.uri).copy(target);
  const a: Attachment = {
    id,
    noteId,
    kind: isPdf ? 'pdf' : 'file',
    name: picked.name,
    mime: picked.mimeType || (isPdf ? 'application/pdf' : 'application/octet-stream'),
    ext,
    size: target.size ?? picked.size ?? 0,
    text: '',
    // A PDF's words are read for search (its own, and its scanned pages' from pictures).
    readState: isPdf ? 'waiting' : '',
    createdAt: Date.now(),
  };
  await save(a);
  if (isPdf) readWordsSoon();
  return a;
}

/** A scan: its PDF is kept; its pages are read for words in the background, then let go. */
export async function addScan(noteId: string, scan: ScanResult, name = `Scan ${stamp()}`): Promise<Attachment> {
  if (!scan.pdf) throw new Error('The scan has no PDF');
  const id = newAttachmentId();
  const target = new File(dir(), `${id}.pdf`);
  await new File(scan.pdf).copy(target);
  for (const [i, p] of scan.pages.entries()) await new File(p).copy(pageOf(id, i + 1));
  const a: Attachment = {
    id,
    noteId,
    kind: 'pdf',
    name: name.endsWith('.pdf') ? name : `${name}.pdf`,
    mime: 'application/pdf',
    ext: 'pdf',
    size: target.size ?? 0,
    pages: scan.pageCount || scan.pages.length,
    text: '',
    readState: scan.pages.length ? 'waiting' : '',
    createdAt: Date.now(),
  };
  await save(a);
  readWordsSoon();
  return a;
}

/** A voice note: the recording is moved in (dictation's recording, or Record's). */
export async function addVoice(noteId: string, uri: string, durationMs: number, id = newAttachmentId()): Promise<Attachment> {
  const ext = extOf(uri, 'm4a');
  const target = new File(dir(), `${id}.${ext}`);
  const src = new File(uri);
  // A recording in the cache is moved; anything else is copied.
  if (uri.includes('/cache/') || uri.includes('Cache')) await src.move(target);
  else await src.copy(target);
  const a: Attachment = {
    id,
    noteId,
    kind: 'voice',
    name: `Voice note ${stamp()}`,
    mime: ext === 'wav' ? 'audio/wav' : 'audio/mp4',
    ext,
    size: target.size ?? 0,
    duration: Math.round(durationMs),
    text: '',
    readState: '',
    createdAt: Date.now(),
  };
  await save(a);
  return a;
}

/** Audio from another app (a WhatsApp voice message, an mp3): kept as a voice note. */
export async function addAudio(
  noteId: string,
  shared: { uri: string; name: string; mime: string; durationMs?: number | null }
): Promise<Attachment> {
  const id = newAttachmentId();
  const ext = extOf(shared.name, extOf(shared.uri, 'm4a'));
  const target = new File(dir(), `${id}.${ext}`);
  await new File(shared.uri).copy(target);
  const a: Attachment = {
    id,
    noteId,
    kind: 'voice',
    name: baseName(shared.name) || `Voice note ${stamp()}`,
    mime: shared.mime.startsWith('audio/') || shared.mime === 'application/ogg' ? shared.mime : 'audio/mp4',
    ext,
    size: target.size ?? 0,
    duration: shared.durationMs ? Math.round(shared.durationMs) : null,
    text: '',
    readState: '',
    createdAt: Date.now(),
  };
  await save(a);
  return a;
}

/** The picture a note shows for a photo, as a data address the note's page can draw. */
export async function photoDataUrl(id: string): Promise<string | null> {
  try {
    const f = viewOf(id);
    if (!f.exists) return null;
    return `data:image/jpeg;base64,${await f.base64()}`;
  } catch (e) {
    logProblem('Showing a photo in a note', e);
    return null;
  }
}

function deleteQuietly(f: File) {
  try {
    if (f.exists) f.delete();
  } catch {
    // Already gone.
  }
}

/** Every file an attachment has (the file, the shown copy, read words, unread pages). */
export function deleteFilesOf(a: Pick<Attachment, 'id' | 'ext' | 'pages'>) {
  deleteQuietly(fileOf(a));
  deleteQuietly(viewOf(a.id));
  deleteQuietly(wordsOf(a.id));
  deleteQuietly(ownWordsOf(a.id));
  deleteQuietly(origOf(a.id));
  // A PDF's waiting pictures can be any of its pages (only its scanned ones).
  for (let p = 1; p <= Math.max(60, a.pages ?? 0); p++) deleteQuietly(pageOf(a.id, p));
}

/**
 * After leaving a note: attachments it no longer shows (deleted from the note) go, files and all.
 * Undo inside the note works until then.
 */
export async function dropUnused(noteId: string, html: string): Promise<void> {
  try {
    const shown = new Set(attachmentIdsIn(html));
    const db = await notesDb();
    const gone = (await listAttachments(db, noteId)).filter((a) => !shown.has(a.id));
    if (!gone.length) return;
    await changeNotes((d) => removeAttachments(d, gone.map((a) => a.id)));
    for (const a of gone) deleteFilesOf(a);
  } catch (e) {
    logProblem('Tidying a note’s files', e);
  }
}

/** Before notes are erased for good: their attachments and files go now. */
export async function eraseFilesOf(noteIds: string[]): Promise<void> {
  try {
    const db = await notesDb();
    const ids = new Set(noteIds);
    const gone = (await listAttachments(db)).filter((a) => ids.has(a.noteId));
    if (!gone.length) return;
    await removeAttachments(db, gone.map((a) => a.id));
    for (const a of gone) deleteFilesOf(a);
  } catch (e) {
    logProblem('Erasing a note’s files', e);
  }
}

/** The files a backup carries for an attachment: the file itself, and a scan's read words. */
export function backupFilesOf(a: Pick<Attachment, 'id' | 'ext'>): File[] {
  return [fileOf(a), wordsOf(a.id)].filter((f) => f.exists);
}

/** Where a backup's file goes back to (its name inside the backup is the same). */
export function restoreTarget(name: string): File | null {
  if (!/^a[0-9a-z]{8,40}\.(?:words\.json|[a-z0-9]{1,8})$/i.test(name)) return null;
  return new File(dir(), name);
}

/** Photos brought back from a backup get their smaller copy for showing in notes. */
export async function ensureViews(): Promise<void> {
  try {
    const db = await notesDb();
    for (const a of await listAttachments(db)) {
      if (a.kind !== 'photo' || viewOf(a.id).exists) continue;
      const f = fileOf(a);
      if (!f.exists) continue;
      const view = await shrink(f.uri, a.width ?? VIEW_PX, a.height ?? VIEW_PX, VIEW_PX, 0.72);
      await new File(view.uri).move(viewOf(a.id));
    }
  } catch (e) {
    logProblem('Making photos’ copies after a restore', e);
  }
}

/**
 * Attachments whose note is gone (erased for good, or never saved) go too, and stray files with
 * no attachment. Run at start and after erasing.
 */
export async function sweepFiles(): Promise<void> {
  try {
    const db = await notesDb();
    const all = await listAttachments(db);
    const notes = new Set((await db.all<{ id: string }>('SELECT id FROM notes')).map((r) => r.id));
    // Voice notes in a quick note not sent yet: theirs is the id the note will have.
    for (const id of draftNoteIds()) notes.add(id);
    const orphans = all.filter((a) => !notes.has(a.noteId) && Date.now() - a.createdAt > 10 * 60_000);
    if (orphans.length) {
      await changeNotes((d) => removeAttachments(d, orphans.map((a) => a.id)));
      for (const a of orphans) deleteFilesOf(a);
    }
    const known = new Set(all.filter((a) => !orphans.includes(a)).map((a) => a.id));
    for (const item of dir().list()) {
      if (!(item instanceof File)) continue;
      const id = item.name.split('.')[0];
      const old = Date.now() - (item.creationTime ?? item.modificationTime ?? Date.now()) > 10 * 60_000;
      // Files of attachments that are gone, and half-written replacements (`<id>.pdf.new`).
      if ((!known.has(id) || item.name.endsWith('.new')) && old) deleteQuietly(item);
    }
  } catch (e) {
    logProblem('Tidying notes’ files', e);
  }
}

// ── Reading words in scans and photos ──────────────────────────────────────────

type Frac = [number, number, number, number];

/**
 * The words read on one page: lines (and their words) with boxes as fractions of the picture
 * (left, top, right, bottom). Saved in `<id>.words.json` for scans: the words are written into
 * the PDF from it (pdf/scanWords.tsx).
 */
export type PageWords = { lines: { t: string; b: Frac; w?: { t: string; b: Frac }[] }[] };

function normalise(o: OcrResult): PageWords {
  const turned = o.rotation === 90 || o.rotation === 270;
  const w = (turned ? o.height : o.width) || 1;
  const h = (turned ? o.width : o.height) || 1;
  const frac = (b: number[]): Frac => [b[0] / w, b[1] / h, b[2] / w, b[3] / h];
  return {
    lines: o.lines.map((l) => ({ t: l.t, b: frac(l.b), w: l.w?.map((x) => ({ t: x.t, b: frac(x.b) })) })),
  };
}

// A scan's words were read and saved: they can go into its PDF (pdf/scanWords.tsx listens).
let scanRead: (() => void) | null = null;
export function onScanRead(fn: () => void): void {
  scanRead = fn;
}

/** English first; Hindi lines are added from the Hindi reader. */
async function readPicture(uri: string): Promise<PageWords> {
  if (!CelestialOcr) return { lines: [] };
  const latin = normalise(await CelestialOcr.read(uri, 'latin'));
  try {
    const deva = normalise(await CelestialOcr.read(uri, 'devanagari'));
    return { lines: [...latin.lines, ...hindiOnly(deva.lines, hasDevanagari)] };
  } catch (e) {
    if ((e as { code?: string }).code !== 'ERR_OCR_UNAVAILABLE') logProblem('Reading Hindi words', e);
    return latin;
  }
}

let reading: Promise<void> | null = null;
let again = false;
let retry: ReturnType<typeof setTimeout> | null = null;

/** What the hidden PDF reader gives back (pdf/pdfReader.tsx): each page's own words, and the
 * pages it left as pictures (written to pageOf); or why it couldn't (`later`: try another time). */
export type PdfWords = { pages: string[]; pictures: number[] } | { failed: string; password?: boolean; later?: boolean };
let readPdf: ((a: Attachment) => Promise<PdfWords>) | null = null;
export function setPdfReader(fn: (a: Attachment) => Promise<PdfWords>): void {
  readPdf = fn;
}
/** Bigger PDFs aren't read on the phone. */
const MAX_READ_BYTES = 50 * 1024 ** 2;

/**
 * A PDF from elsewhere (or a scan whose page pictures are gone): its own words, page by page.
 * Gives the page count when some pages came back as pictures to read (their own words wait in
 * ownWordsOf), or null when it's done one way or another (or will be tried another time).
 */
async function readOwnWords(a: Attachment): Promise<number | null> {
  if (!readPdf) return null;
  const set = (patch: Parameters<typeof updateAttachment>[2]) => changeNotes((d) => updateAttachment(d, a.id, patch));
  const file = fileOf(a);
  if (!file.exists || (file.size ?? 0) > MAX_READ_BYTES) {
    logProblem('Reading a PDF’s words', new Error(`${a.name}: ${file.exists ? 'too big to read on the phone' : 'its file is missing'}`));
    await set({ readState: 'failed' });
    return null;
  }
  const r = await readPdf(a);
  if ('failed' in r) {
    for (const f of picturesOf(a.id)) deleteQuietly(f);
    if (r.later) return null;
    logProblem('Reading a PDF’s words', new Error(`${a.name}: ${r.failed}`));
    await set({ readState: 'failed' });
    return null;
  }
  if (!r.pictures.length || !CelestialOcr) {
    for (const p of r.pictures) deleteQuietly(pageOf(a.id, p));
    await set({ text: joinPages([], r.pages), readState: 'done', pages: r.pages.length });
    return null;
  }
  const own = ownWordsOf(a.id);
  own.create({ overwrite: true });
  await own.write(JSON.stringify({ pages: r.pages }));
  await set({ pages: r.pages.length });
  return r.pages.length;
}

/** Photos read before Update 56 are read once more (words in place, no English twice). */
const REREAD_KEY = 'notes.photosReadAgain.56';

async function readWaiting(): Promise<void> {
  const db = await notesDb();
  if (appStorage.getItem(REREAD_KEY) !== '1') {
    await changeNotes((d) => d.run("UPDATE attachments SET read_state = 'waiting' WHERE kind = 'photo' AND read_state = 'done'"));
    appStorage.setItem(REREAD_KEY, '1');
  }
  // PDFs from elsewhere weren't read before (left at ''): they are now.
  const waiting = (await listAttachments(db)).filter((a) => a.readState === 'waiting' || (a.kind === 'pdf' && a.readState === ''));
  for (const a of waiting) {
    try {
      let pageCount = a.pages ?? 0;
      if (a.kind === 'pdf' && !ownWordsOf(a.id).exists && !pageOf(a.id, 1).exists) {
        const read = await readOwnWords(a);
        if (read === null) continue;
        pageCount = read;
      }
      if (!CelestialOcr) continue;
      const ownFile = a.kind === 'pdf' ? ownWordsOf(a.id) : null;
      const own = ownFile?.exists ? ((JSON.parse(await ownFile.text()) as { pages?: string[] }).pages ?? []) : null;
      // One entry per page, in order (null: that page has no picture: a PDF's page with its own words).
      const pages: (PageWords | null)[] = [];
      if (a.kind === 'photo') {
        const orig = origOf(a.id);
        const f = orig.exists ? orig : fileOf(a);
        if (!f.exists) {
          // Its picture isn't on this phone (yet): the words read before stay.
          await changeNotes((d) => updateAttachment(d, a.id, { readState: a.text ? 'done' : 'failed' }));
          continue;
        }
        pages.push(await readPicture(f.uri));
      } else {
        for (let p = 1; p <= pageCount; p++) {
          const f = pageOf(a.id, p);
          pages.push(f.exists ? await readPicture(f.uri) : null);
        }
      }
      const text = joinPages(
        pages.map((pg) => (pg ? layoutLines(pg.lines) : null)),
        own
      );
      // A scan made here gets its read words written into its PDF (pdf/scanWords.tsx); a PDF from
      // elsewhere is left as it came (it may be signed).
      if (a.kind === 'pdf' && !own && pages.some(Boolean)) {
        const wf = wordsOf(a.id);
        wf.create({ overwrite: true });
        await wf.write(JSON.stringify({ pages }));
      }
      await changeNotes((d) => updateAttachment(d, a.id, { text, readState: 'done' }));
      // The page pictures were only kept for reading.
      if (a.kind === 'pdf') for (let p = 1; p <= pageCount; p++) deleteQuietly(pageOf(a.id, p));
      if (ownFile) deleteQuietly(ownFile);
      if (a.kind === 'photo') deleteQuietly(origOf(a.id));
      if (a.kind === 'pdf' && !own) scanRead?.();
    } catch (e) {
      if ((e as { code?: string }).code === 'ERR_OCR_UNAVAILABLE') {
        // Google Play services is still fetching the reader: try again in a few minutes.
        if (retry) clearTimeout(retry);
        retry = setTimeout(readWordsSoon, 3 * 60_000);
        return;
      }
      logProblem('Reading the words in a scan, photo or PDF', new Error(`${a.name}: ${why(e)}`));
      // Its ⋯ sheet says so and offers to read again (the page pictures are kept for that).
      await changeNotes((d) => updateAttachment(d, a.id, { readState: 'failed' }));
    }
  }
}

/** Reads the words in waiting scans, photos and PDFs, one at a time, in the background. */
export function readWordsSoon(): void {
  if (reading) {
    again = true; // something new came in while reading: one more round after this one
    return;
  }
  reading = readWaiting()
    .catch((e) => logProblem('Reading words in scans', e))
    .finally(() => {
      reading = null;
      if (again) {
        again = false;
        readWordsSoon();
      }
    });
}

export const KIND_LABEL: Record<AttachmentKind, string> = {
  photo: 'Photo',
  pdf: 'PDF',
  file: 'File',
  voice: 'Voice note',
};
