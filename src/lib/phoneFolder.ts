/**
 * Saving a copy of a file into a folder on the phone (Documents, Downloads, …), chosen once and
 * remembered. Used by Scan to PDF, a note's PDFs and files, and backups.
 */
import { Directory, File, FileMode } from 'expo-file-system';

import { appStorage } from './storage';

/** The folder chosen last time (the key is Scan to PDF's, so its folder carries over). */
const FOLDER_KEY = 'pdf.folder';

/** A name a phone folder accepts: no slashes, colons or other marks file names can't have. */
export function safeFileName(name: string, fallback = 'File'): string {
  const clean = name
    .replace(/[\\/:*?"<>|\n\r\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  return clean || fallback;
}

/** "content://…/tree/primary%3ADocuments%2FScans" → "Scans". */
export function folderLabel(uri: string): string {
  const last = decodeURIComponent(uri.split('/').pop() ?? '');
  return last.split(/[:/]/).filter(Boolean).pop() || 'your folder';
}

export function savedFolder(): string | null {
  const v = appStorage.getItem(FOLDER_KEY);
  return typeof v === 'string' && v ? v : null;
}

/** Backing out of the folder picker. */
export function isCancel(e: unknown): boolean {
  return /cancel/i.test(e instanceof Error ? e.message : String(e));
}

const CHUNK = 1024 * 1024;

/** Copies in pieces, so a big file never sits whole in memory. */
async function copyBytes(src: File, target: File): Promise<void> {
  if ((src.size ?? 0) < 32 * CHUNK) {
    await target.write(await src.bytes());
    return;
  }
  const from = src.open(FileMode.ReadOnly);
  let to: ReturnType<File['open']> | null = null;
  try {
    to = target.open(FileMode.WriteOnly);
    for (;;) {
      const piece = await from.readBytes(CHUNK);
      if (!piece.length) break;
      await to.writeBytes(piece);
    }
  } finally {
    from.close();
    to?.close();
  }
}

/**
 * Saves a copy as `name` (with its extension) into the folder chosen once (asked the first time,
 * or when `choose` is set). Resolves to the folder's name. Throws if the picker is backed out of
 * (check with isCancel).
 */
export async function saveToPhone(src: File, name: string, mime: string, choose = false): Promise<string> {
  let dirUri = choose ? null : savedFolder();
  if (!dirUri) {
    const picked = await Directory.pickDirectoryAsync();
    dirUri = picked.uri;
    appStorage.setItem(FOLDER_KEY, dirUri);
  }
  const target = new Directory(dirUri).createFile(name, mime);
  await copyBytes(src, target);
  return folderLabel(dirUri);
}
