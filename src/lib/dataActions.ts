import { Share } from 'react-native';

import { exportAll, importAll } from '../notes/sql';
import { changeNotes, notesDb } from '../notes/store';
import { makeBackup, type BackupData } from './backup';
import { logProblem } from './problems';
import { appStorage } from './storage';
import { useStore } from './store';

/** Back up, restore and undo a restore. The store's own persistence saves every change. */

const UNDO_KEY = 'celestial-before-restore';
const LAST_SHARED_KEY = 'celestial-last-backup';

export function currentData(): BackupData {
  const s = useStore.getState();
  return { items: s.items, tags: s.tags, sliderHint: s.sliderHint };
}

/** Alarms and reminders, plus every note and folder. */
export async function currentDataWithNotes(): Promise<BackupData> {
  const data = currentData();
  try {
    return { ...data, notes: await exportAll(await notesDb()) };
  } catch (e) {
    logProblem('Reading notes for the backup', e);
    return data;
  }
}

/** Opens the share sheet with the whole backup as a message. */
export async function shareBackup(): Promise<void> {
  const text = makeBackup(await currentDataWithNotes());
  await Share.share({ message: text, title: 'Celestial backup' }, { dialogTitle: 'Save your Celestial backup' });
  try {
    appStorage.setItem(LAST_SHARED_KEY, String(Date.now()));
  } catch (e) {
    logProblem('Saving the backup time', e);
  }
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
export async function applyBackup(data: BackupData): Promise<number> {
  try {
    appStorage.setItem(UNDO_KEY, JSON.stringify({ at: Date.now(), data: currentData() }));
  } catch (e) {
    logProblem('Keeping a copy before the restore', e);
  }
  useStore.setState({ items: data.items, tags: data.tags, sliderHint: data.sliderHint });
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
  useStore.setState({ items: saved.data.items, tags: saved.data.tags, sliderHint: hint });
  try {
    appStorage.removeItem(UNDO_KEY);
  } catch {
    // stays available; harmless
  }
  return true;
}
