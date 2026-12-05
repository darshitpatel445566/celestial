import { Share } from 'react-native';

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

/** Opens the share sheet with the whole backup as a message. */
export async function shareBackup(): Promise<void> {
  const text = makeBackup(currentData());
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

/** Replaces everything with the backup, keeping what was there so the restore can be undone. */
export function applyBackup(data: BackupData): void {
  try {
    appStorage.setItem(UNDO_KEY, JSON.stringify({ at: Date.now(), data: currentData() }));
  } catch (e) {
    logProblem('Keeping a copy before the restore', e);
  }
  useStore.setState({ items: data.items, tags: data.tags, sliderHint: data.sliderHint });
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
