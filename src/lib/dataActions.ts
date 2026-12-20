import { useBrowser } from '../browser/store';
import { reminderTimes, setReminderTimes, syncRevisionSoon } from '../notes/revisionReminders';
import { File, FileMode, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';

import { backupFilesOf, ensureViews, readWordsSoon, restoreTarget } from '../notes/files';
import { exportAll, importAll } from '../notes/sql';
import { changeNotes, notesDb } from '../notes/store';
import { makeBackup, type BackupData } from './backup';
import { saveToPhone } from './phoneFolder';
import { logProblem } from './problems';
import { appStorage } from './storage';
import { useStore } from './store';
import { copyEntry, entryBytes, fromUtf8, NotAZip, readZip, ZipWriter, type ZipEntry } from './zip';

/** Back up, restore and undo a restore. The store's own persistence saves every change. */

const UNDO_KEY = 'celestial-before-restore';
const LAST_SHARED_KEY = 'celestial-last-backup';

export function currentData(): BackupData {
  const s = useStore.getState();
  return { items: s.items, tags: s.tags, sliderHint: s.sliderHint, tasks: s.tasks };
}

/** Alarms and reminders, plus every note and folder. */
export async function currentDataWithNotes(): Promise<BackupData> {
  const data: BackupData = { ...currentData(), revisionTimes: reminderTimes(), browser: browserData() };
  try {
    return { ...data, notes: await exportAll(await notesDb()) };
  } catch (e) {
    logProblem('Reading notes for the backup', e);
    return data;
  }
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "Celestial backup 13 Dec 2026 17-05.zip" */
function backupName(d = new Date()) {
  const two = (n: number) => String(n).padStart(2, '0');
  return `Celestial backup ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()} ${two(d.getHours())}-${two(d.getMinutes())}.zip`;
}

function markShared() {
  try {
    appStorage.setItem(LAST_SHARED_KEY, String(Date.now()));
  } catch (e) {
    logProblem('Saving the backup time', e);
  }
}

async function addFile(w: ZipWriter, path: string, f: File) {
  const h = f.open(FileMode.ReadOnly);
  try {
    await w.addFrom(path, h);
  } finally {
    h.close();
  }
}

/**
 * The backup as one file: `backup.json` (alarms, reminders, tags and notes, the same text as
 * before) and every note's photos, scans, files and voice notes under `files/`.
 */
export async function makeBackupFile(progress: (text: string) => void = () => {}): Promise<File> {
  const data = await currentDataWithNotes();
  for (const item of Paths.cache.list()) {
    if (item instanceof File && item.name.startsWith('Celestial backup')) item.delete();
  }
  const json = new File(Paths.cache, 'backup.json');
  json.create({ overwrite: true });
  await json.write(makeBackup(data));
  const zip = new File(Paths.cache, backupName());
  zip.create({ overwrite: true });
  const out = zip.open(FileMode.ReadWrite);
  try {
    const w = new ZipWriter(out);
    await addFile(w, 'backup.json', json);
    const atts = data.notes?.attachments ?? [];
    for (const [i, a] of atts.entries()) {
      progress(`Packing files: ${i + 1} of ${atts.length}…`);
      for (const f of backupFilesOf(a)) await addFile(w, `files/${f.name}`, f);
    }
    await w.finish();
  } catch (e) {
    out.close();
    throw e;
  } finally {
    json.delete();
  }
  return zip;
}

/** The share sheet with the backup file (Drive, WhatsApp to yourself, email…). */
export async function shareBackupFile(file: File): Promise<void> {
  await Sharing.shareAsync(file.uri, { mimeType: 'application/zip', dialogTitle: 'Save your Celestial backup' });
  markShared();
}

/** A copy in a folder on the phone (chosen once). Resolves to the folder's name. */
export async function saveBackupToPhone(file: File, choose = false): Promise<string> {
  const where = await saveToPhone(file, file.name, 'application/zip', choose);
  markShared();
  return where;
}

/** A backup file picked for restoring: its text, and (for a .zip) where its files are. */
export type PickedBackup = { text: string; zip: File | null; files: number; server?: boolean };

/** Reads a backup file: a .zip from Celestial, or an older backup saved as text. */
export async function readBackupFile(uri: string): Promise<PickedBackup> {
  const f = new File(uri);
  const h = f.open(FileMode.ReadOnly);
  try {
    const head = await h.readBytes(2);
    if (head[0] !== 0x50 || head[1] !== 0x4b) {
      h.close();
      return { text: await f.text(), zip: null, files: 0 };
    }
    const entries = await readZip(h);
    const main = entries.find((e) => e.name === 'backup.json');
    if (!main) throw new NotAZip('This .zip isn’t a Celestial backup (it has no backup.json).');
    const text = fromUtf8(await entryBytes(h, main));
    h.close();
    return { text, zip: f, files: entries.filter((e) => e.name.startsWith('files/')).length };
  } catch (e) {
    h.close();
    throw e;
  }
}

/** After restoring from a .zip: notes' files go back (ones already here are kept). */
export async function restoreFiles(zip: File, progress: (text: string) => void = () => {}): Promise<number> {
  const h = zip.open(FileMode.ReadOnly);
  let n = 0;
  try {
    const entries: ZipEntry[] = (await readZip(h)).filter((e) => e.name.startsWith('files/'));
    for (const [i, e] of entries.entries()) {
      const target = restoreTarget(e.name.slice('files/'.length));
      if (!target || target.exists) continue;
      progress(`Bringing back files: ${i + 1} of ${entries.length}…`);
      target.create({ overwrite: true });
      const out = target.open(FileMode.WriteOnly);
      try {
        await copyEntry(h, e, out);
        n++;
      } finally {
        out.close();
      }
    }
  } finally {
    h.close();
  }
  // Photos get their smaller copy; scans and photos not read yet are read for search.
  await ensureViews();
  readWordsSoon();
  return n;
}

export function lastSharedAt(): number | null {
  try {
    const raw = appStorage.getItem(LAST_SHARED_KEY) as string | null;
    const n = raw ? Number(raw) : NaN;
    return Number.isFinite(n) ? n : null;
  } catch {
    return null;
  }
}

/**
 * Replaces the alarms and reminders with the backup's, keeping what was there so that part can be
 * undone. Notes are added instead: none you have now is removed, and one edited since the backup
 * keeps your newer text. Resolves to how many notes came in.
 */
/** The browser's kept state (its functions left out). */
function browserData(): Record<string, unknown> {
  return Object.fromEntries(Object.entries(useBrowser.getState()).filter(([, v]) => typeof v !== 'function'));
}

/** The browser from a backup: bookmarks and recent pages are added to yours (by address); the rest replaces. */
function restoreBrowser(b: Record<string, unknown>) {
  const now = useBrowser.getState() as unknown as Record<string, unknown>;
  const next: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(b)) {
    const had = now[k];
    if (!(k in now) || typeof had === 'function') continue;
    if (Array.isArray(had) !== Array.isArray(v) || (had !== null && v !== null && typeof had !== typeof v)) continue;
    if ((k === 'bookmarks' || k === 'history') && Array.isArray(had) && Array.isArray(v)) {
      const seen = new Set(had.map((p) => (p as { url?: string }).url));
      next[k] = [...had, ...v.filter((p) => typeof (p as { url?: unknown })?.url === 'string' && !seen.has((p as { url: string }).url))];
    } else next[k] = v;
  }
  useBrowser.setState(next as Partial<ReturnType<typeof useBrowser.getState>>);
}

export async function applyBackup(data: BackupData): Promise<number> {
  try {
    appStorage.setItem(UNDO_KEY, JSON.stringify({ at: Date.now(), data: currentData() }));
  } catch (e) {
    logProblem('Keeping a copy before the restore', e);
  }
  useStore.setState({ items: data.items, tags: data.tags, sliderHint: data.sliderHint, tasks: data.tasks ?? [] });
  try {
    if (data.revisionTimes?.length) setReminderTimes(data.revisionTimes);
    if (data.browser) restoreBrowser(data.browser);
  } catch (e) {
    logProblem('Restoring revision times or the browser', e);
  }
  syncRevisionSoon();
  const notes = data.notes;
  if (!notes || (notes.notes.length === 0 && notes.folders.length === 0)) return 0;
  try {
    return await changeNotes((db) => importAll(db, notes));
  } catch (e) {
    logProblem('Restoring notes', e);
    return 0;
  }
}

type Saved = { at: number; data: BackupData };

function readSaved(): Saved | null {
  try {
    const raw = appStorage.getItem(UNDO_KEY) as string | null;
    if (!raw) return null;
    const v = JSON.parse(raw) as Partial<Saved>;
    if (typeof v.at !== 'number' || !v.data || !Array.isArray(v.data.items) || !Array.isArray(v.data.tags)) return null;
    return v as Saved;
  } catch {
    return null;
  }
}

/** When the last restore happened, if it can still be undone. */
export function restoreUndoAt(): number | null {
  return readSaved()?.at ?? null;
}

/** Puts back what was there before the last restore. */
export function undoRestore(): boolean {
  const saved = readSaved();
  if (!saved) return false;
  const hint = saved.data.sliderHint ?? { alarm: true, pre: true };
  useStore.setState({ items: saved.data.items, tags: saved.data.tags, sliderHint: hint, tasks: saved.data.tasks ?? [] });
  try {
    appStorage.removeItem(UNDO_KEY);
  } catch {
    // stays available; harmless
  }
  return true;
}
