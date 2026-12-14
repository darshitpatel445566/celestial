/**
 * Things the app puts into a note's text from elsewhere — a voice note's text (Make text), quotes
 * from a PDF — go to the note's page at once while it is open, else wait (kept on the phone) and
 * go in when the note next opens.
 */
import type { CelCommand } from './editor/protocol';
import { appStorage } from '../lib/storage';

export type NoteCommand = Extract<CelCommand, { cmd: 'voiceText' } | { cmd: 'quotes' }>;

const KEY = 'notes.pending';
/** Before quotes, only Make text waited (its own list). */
const OLD_KEY = 'makeText.pending';
const open = new Map<string, (c: NoteCommand) => void>();

/** A note's page takes commands while it is open. */
export function onNoteCommands(noteId: string, put: (c: NoteCommand) => void): () => void {
  open.set(noteId, put);
  return () => {
    if (open.get(noteId) === put) open.delete(noteId);
  };
}

export function isNoteOpen(noteId: string): boolean {
  return open.has(noteId);
}

function read(key: string): Record<string, unknown[]> {
  try {
    const raw = appStorage.getItem(key);
    const v = JSON.parse(typeof raw === 'string' ? raw : '{}') as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown[]>) : {};
  } catch {
    return {};
  }
}

/** What waited for this note (oldest first); it is taken out of the list. */
export function takePending(noteId: string): NoteCommand[] {
  const all = read(KEY);
  const mine = (all[noteId] ?? []) as NoteCommand[];
  if (mine.length) {
    delete all[noteId];
    appStorage.setItem(KEY, JSON.stringify(all));
  }
  // Text made by an older version of the app, still waiting.
  const old = read(OLD_KEY);
  const made = (old[noteId] ?? []) as { attId: string; title: string; paragraphs: string[] }[];
  if (made.length) {
    delete old[noteId];
    appStorage.setItem(OLD_KEY, JSON.stringify(old));
  }
  return [...made.map((m): NoteCommand => ({ cmd: 'voiceText', id: m.attId, title: m.title, paragraphs: m.paragraphs })), ...mine];
}

/** Into the note now if it is open (true), else when it next opens (false). */
export function deliverToNote(noteId: string, c: NoteCommand): boolean {
  const put = open.get(noteId);
  if (put) {
    put(c);
    return true;
  }
  const all = read(KEY);
  all[noteId] = [...(all[noteId] ?? []), c];
  appStorage.setItem(KEY, JSON.stringify(all));
  return false;
}
